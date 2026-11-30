/* global document, location, fetch, AbortController */

const merge = require('lodash.merge');

const logger = require('../../utils/logger');
const addHandlers = require('../addHandlers');
const collectModules = require('../collectModules');
const chalk = require('chalk');

const baseConfig = {
    url: {},
    name: 'checkout',
    modules: {},
};

/**
 * How many add-to-cart candidates of one products grid are tried before
 * moving on to the next source.
 */
const MAX_GRID_CANDIDATES = 10;

/**
 * Time limit of one add-to-cart or cart request, in milliseconds.
 */
const REQUEST_TIMEOUT_MS = 30000;

/**
 * Removes basic-auth credentials from every URL in the text (for logs and
 * error messages: puppeteer errors quote the URL as it was asked).
 *
 * @param {string} text
 * @returns {string}
 */
const hideCredentials = (text) =>
    String(text).replace(/(https?:\/\/)[^/@\s]*@/gi, '$1');

/**
 * Returns the URL without basic-auth credentials: fetch() refuses such URLs,
 * the browser already knows the credentials from the first navigation.
 *
 * @param {string} url
 * @returns {string}
 */
const withoutCredentials = (url) => {
    const parsed = new URL(url);
    parsed.username = '';
    parsed.password = '';
    return parsed.href;
};

/**
 * Reads the add-to-cart candidates of the page that is currently open.
 *
 * Grid buttons: the product id and the add-to-cart URL come from the button
 * (data-form_product / data-form_action, as on Prilla and Snus), from its form
 * (product input / form action, the Magento default) or from data-post.
 * The product page: the #product_addtocart_form form.
 * Disabled and "notify me" buttons are skipped.
 *
 * @param {Page} page Puppeteer page.
 * @param {string} kind "grid" or "product".
 * @returns {Promise<Array<{action: string, product: string}>>}
 */
const readCandidates = (page, kind) =>
    page
        .evaluate((kind) => {
            const absolute = (url) => {
                const parsed = new URL(url, location.href);
                parsed.username = '';
                parsed.password = '';
                return parsed.href;
            };
            const fromForm = (form) => {
                if (!form) {
                    return {};
                }
                const productInput = form.querySelector('[name="product"]');
                return {
                    action: form.getAttribute('action'),
                    product: productInput ? productInput.value : '',
                };
            };

            const candidates = [];
            if (kind === 'product') {
                const found = fromForm(
                    document.querySelector('#product_addtocart_form')
                );
                if (found.action && found.product) {
                    candidates.push(found);
                }
            } else {
                const buttons = document.querySelectorAll(
                    '.products-grid button.tocart, .products-grid .action.tocart'
                );
                Array.prototype.forEach.call(buttons, (button) => {
                    if (
                        button.disabled ||
                        /\b(disabled|notify)\b/i.test(button.className)
                    ) {
                        return;
                    }

                    const form = fromForm(
                        button.form || button.closest('form')
                    );
                    let action =
                        button.getAttribute('data-form_action') || form.action;
                    let product =
                        button.getAttribute('data-form_product') ||
                        form.product;
                    const post = button.getAttribute('data-post');
                    if ((!action || !product) && post) {
                        try {
                            const parsed = JSON.parse(post);
                            action = action || parsed.action;
                            product =
                                product || (parsed.data && parsed.data.product);
                        } catch (e) {
                            // not a JSON data-post, skip it
                        }
                    }

                    if (action && product) {
                        candidates.push({ action, product });
                    }
                });
            }

            const seen = {};
            return candidates
                .map((candidate) => ({
                    action: absolute(candidate.action),
                    product: String(candidate.product),
                }))
                .filter((candidate) => {
                    if (seen[candidate.product]) {
                        return false;
                    }
                    seen[candidate.product] = true;
                    return true;
                });
        }, kind)
        .catch((err) => {
            logger.warn(`Could not read add-to-cart buttons: ${err.message}`);
            return [];
        });

/**
 * Puts ONE piece of the product into the cart and tells whether the cart now
 * holds something.
 *
 * The quantity is always 1, never the quantity of the button (a tier of 50 on
 * Prilla): the store refuses a tier that is larger than the salable stock with
 * an HTTP 200 answer, the cart stays empty, the checkout page redirects to the
 * home page and the home page modules end up in the checkout bundle. That is why
 * success is checked in the cart itself (customer section "cart"), not by the
 * status of the add-to-cart answer.
 *
 * @param {Page} page Puppeteer page of the store.
 * @param {{action: string, product: string}} candidate
 * @returns {Promise<{added: boolean, count: number, answer: string}>}
 */
const addOne = (page, candidate, sectionUrl) =>
    page
        .evaluate(
            async (candidate, sectionUrl, timeoutMs) => {
                // A hanging server must not hang the deploy: every request gets a limit.
                const timedFetch = (url, options) => {
                    const controller = new AbortController();
                    const timer = setTimeout(
                        () => controller.abort(),
                        timeoutMs
                    );
                    return fetch(
                        url,
                        Object.assign({ signal: controller.signal }, options)
                    ).finally(() => clearTimeout(timer));
                };
                const cookie = document.cookie.match(
                    /(?:^|;\s*)form_key=([^;]+)/
                );
                const input = document.querySelector('input[name="form_key"]');
                const formKey = cookie
                    ? decodeURIComponent(cookie[1])
                    : input
                    ? input.value
                    : '';
                const headers = { 'X-Requested-With': 'XMLHttpRequest' };

                const addResponse = await timedFetch(candidate.action, {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: Object.assign(
                        {
                            'Content-Type':
                                'application/x-www-form-urlencoded; charset=UTF-8',
                        },
                        headers
                    ),
                    body: new URLSearchParams({
                        product: candidate.product,
                        qty: '1',
                        form_key: formKey,
                    }).toString(),
                });
                const answer = (await addResponse.text()).slice(0, 200);

                const sections = await timedFetch(sectionUrl, {
                    credentials: 'same-origin',
                    headers,
                }).then((response) => response.json());
                const cart = sections && sections.cart ? sections.cart : {};
                const count = Number(cart.summary_count) || 0;

                return {
                    added: count > 0,
                    count,
                    answer: `${addResponse.status} ${answer}`,
                };
            },
            candidate,
            sectionUrl,
            REQUEST_TIMEOUT_MS
        )
        .catch((err) => ({
            added: false,
            count: 0,
            answer: hideCredentials(err.message),
        }));

/**
 * Opens a page and tries its add-to-cart candidates one by one until one of
 * them really lands in the cart.
 *
 * @returns {Promise<boolean>}
 */
const addFromPage = async (page, url, kind, tried, sectionUrl) => {
    if (!url) {
        return false;
    }

    logger.log(
        chalk.blueBright(`⇒`) +
            ` Looking for a product to add on "` +
            chalk.blueBright(hideCredentials(url)) +
            `"`
    );
    await page
        .goto(url, { waitUntil: 'networkidle0' })
        .catch((err) => logger.warn(hideCredentials(err.message)));

    const candidates = (await readCandidates(page, kind))
        .filter((candidate) => tried.indexOf(candidate.product) === -1)
        .slice(0, MAX_GRID_CANDIDATES);
    for (const candidate of candidates) {
        tried.push(candidate.product);

        const result = await addOne(page, candidate, sectionUrl);
        if (result.added) {
            logger.ready(
                `Product ${candidate.product} added to the cart (1 pc, cart holds ${result.count}).`
            );
            return true;
        }

        logger.warn(
            `Product ${candidate.product} did not land in the cart (answer: ${result.answer}), trying the next one.`
        );
    }

    return false;
};

/**
 * Prepares a bundle configuration for all modules loaded on cart and checkout pages.
 *
 * A product has to be in the cart, otherwise Magento redirects the checkout
 * page elsewhere and the wrong modules are collected. Sources, in this order:
 * the products grid of the category page, the product page, the products grid
 * of the home page. When nothing lands in the cart, the generation fails with
 * an error instead of writing a configuration without the checkout bundle.
 *
 * @param {BrowserContext} browserContext Puppeteer's BrowserContext object.
 * @param {object} generationConfig Generation configuration object.
 * @param {string} generationConfig.homeUrl Store home URL (also the store base).
 * @param {string} generationConfig.categoryUrl URL to a category page.
 * @param {string} generationConfig.productUrl URL to a purchasable product page.
 */
const checkout = async (browserContext, generationConfig) => {
    const homeUrl = generationConfig.homeUrl;
    const bundleConfig = merge({}, baseConfig);
    const bundleName = bundleConfig.name;
    const page = await browserContext.newPage();

    addHandlers(page, homeUrl, generationConfig.loadExt);

    logger.log(chalk.blueBright(`⇒`) + ` Adding a product to the cart`);

    // Derive the checkout and cart URLs from the store base (homeUrl) instead
    // of a hardcoded store-view path, so they work on any store view.
    const storeBase = homeUrl.endsWith('/') ? homeUrl : `${homeUrl}/`;
    const checkoutUrl = new URL('checkout', storeBase).href;
    const sectionUrl = withoutCredentials(
        new URL(
            'customer/section/load/?sections=cart&force_new_section_timestamp=true',
            storeBase
        ).href
    );

    const tried = [];
    const added =
        (await addFromPage(
            page,
            generationConfig.categoryUrl,
            'grid',
            tried,
            sectionUrl
        )) ||
        (await addFromPage(
            page,
            generationConfig.productUrl,
            'product',
            tried,
            sectionUrl
        )) ||
        (await addFromPage(page, homeUrl, 'grid', tried, sectionUrl));

    if (!added) {
        await page.close();
        throw new Error(
            `Checkout bundle: no product could be added to the cart (tried ${
                tried.length
            }: ${
                tried.join(', ') || 'no add-to-cart button found'
            }). The configuration is not written.`
        );
    }

    logger.log(
        chalk.blueBright(`⇒`) +
            ` Collecting checkout page "` +
            chalk.blueBright(hideCredentials(checkoutUrl)) +
            `"`
    );

    // A network hiccup (net::ERR_NETWORK_CHANGED and the like) aborts the
    // navigation and leaves the page where it was; try again a couple of times.
    let checkoutResponse = null;
    for (let attempt = 1; attempt <= 3 && !checkoutResponse; attempt++) {
        checkoutResponse = await page
            .goto(checkoutUrl, { waitUntil: 'networkidle0' })
            .catch((err) => {
                logger.warn(
                    `Checkout page, attempt ${attempt} of 3: ${hideCredentials(
                        err.message
                    )}`
                );
                return null;
            });
    }

    // The cart was checked above, so this is only a safety net: if Magento still
    // sent us away from the checkout, or answered with an error page, the
    // modules of another page would be taken.
    const landedOn = page.url();
    const status = checkoutResponse ? checkoutResponse.status() : 0;
    const hasCheckout = await page
        .evaluate(() => !!document.querySelector('#checkout'))
        .catch(() => false);
    if (
        !/\/checkout\/?$/.test(new URL(landedOn).pathname) ||
        status >= 400 ||
        !hasCheckout
    ) {
        await page.close();
        throw new Error(
            `Checkout bundle: ${hideCredentials(
                checkoutUrl
            )} ended on ${hideCredentials(landedOn)} (HTTP ${
                status || 'no answer'
            }${
                hasCheckout ? '' : ', no #checkout element'
            }), not on the checkout page.`
        );
    }

    const checkoutModules = await collectModules(
        page,
        generationConfig.exclMods
    );

    merge(bundleConfig.modules, checkoutModules);

    logger.debug(`page.close`);
    await page.close();

    logger.success(`Finished collecting modules for bundle "${bundleName}".\n`);

    return bundleConfig;
};

module.exports = checkout;
