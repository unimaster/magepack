const fs = require('fs');
const path = require('path');

/**
 * Modules every Magento 2 checkout loads once its payment step is rendered.
 * A checkout bundle without them was collected before the payment methods
 * appeared, and the payment step would load module by module.
 */
const CORE_CHECKOUT_MODULES = [
    'Magento_Checkout/js/view/payment/default',
    'Magento_Checkout/js/action/place-order',
];

/**
 * Share of the previous checkout modules (checkout and common bundles
 * together) a new configuration may lose without --allow-smaller.
 */
const MAX_LOST_SHARE = 0.05;

/**
 * How many lost modules an error message lists.
 */
const LIST_LIMIT = 20;

const bundleName = (bundle) => String(bundle.name).replace(/\?.*/, '');

/**
 * Names of the checkout and common modules of a configuration.
 *
 * @param {object[]} bundles
 * @returns {Set<string>|null} null when there is no checkout bundle.
 */
const checkoutModules = (bundles) => {
    const checkout = bundles.find((b) => bundleName(b) === 'checkout');
    if (!checkout) {
        return null;
    }
    const common = bundles.find((b) => bundleName(b) === 'common');
    return new Set([
        ...Object.keys(checkout.modules || {}),
        ...Object.keys((common && common.modules) || {}),
    ]);
};

/**
 * Reads the configuration a previous run wrote to the same path.
 *
 * @param {string} configPath
 * @returns {object[]|null} null when there is none or it cannot be read.
 */
const readPrevious = (configPath) => {
    const file = path.resolve(configPath);
    if (!fs.existsSync(file)) {
        return null;
    }
    try {
        delete require.cache[file];
        const previous = require(file);
        return Array.isArray(previous) ? previous : null;
    } catch (err) {
        return null;
    }
};

/**
 * Checks a freshly collected configuration before it replaces the previous one.
 *
 * Throws when the checkout bundle lacks the payment step (the core modules and
 * the ones given in `checkoutModules`), or when it lost more than 5% of the
 * modules the previous configuration had in checkout and common, unless
 * `allowSmaller` is set.
 *
 * @param {object[]} bundles New configuration (after the common bundle was extracted).
 * @param {object[]|null} previous Previous configuration, if any.
 * @param {{checkoutModules?: string, allowSmaller?: boolean}} options
 * @returns {string[]} Notes for the log.
 */
const checkConfig = (bundles, previous, options = {}) => {
    const notes = [];
    const current = checkoutModules(bundles);
    if (!current) {
        return notes;
    }

    const required = CORE_CHECKOUT_MODULES.concat(
        String(options.checkoutModules || '')
            .split(',')
            .map((m) => m.trim())
            .filter(Boolean)
    );
    const absent = required.filter((m) => !current.has(m));
    if (absent.length) {
        throw new Error(
            `Checkout bundle: the payment step was not collected, missing ${absent.join(
                ', '
            )} (${
                current.size
            } checkout and common modules). The configuration is not written.`
        );
    }

    const before = previous ? checkoutModules(previous) : null;
    if (!before || !before.size) {
        notes.push(
            `Checkout bundle: ${current.size} checkout and common modules, no previous configuration to compare with.`
        );
        return notes;
    }
    // A previous checkout without the payment step was collected on another
    // page (a redirect away from an empty cart): nothing to compare with.
    if (CORE_CHECKOUT_MODULES.some((m) => !before.has(m))) {
        notes.push(
            `Checkout bundle: ${current.size} checkout and common modules; the previous configuration had no payment step, not compared.`
        );
        return notes;
    }

    const lost = [...before].filter((m) => !current.has(m));
    const summary = `${current.size} checkout and common modules, previous ${before.size}, lost ${lost.length}`;
    if (lost.length > before.size * MAX_LOST_SHARE) {
        const listed = lost.slice(0, LIST_LIMIT).join(', ');
        const more =
            lost.length > LIST_LIMIT
                ? ` and ${lost.length - LIST_LIMIT} more`
                : '';
        if (!options.allowSmaller) {
            throw new Error(
                `Checkout bundle: ${summary}, more than ${
                    MAX_LOST_SHARE * 100
                }% of the previous configuration: ${listed}${more}. ` +
                    `The configuration is not written; run again, or pass --allow-smaller if the checkout really lost these modules.`
            );
        }
        notes.push(
            `Checkout bundle: ${summary} (allowed by --allow-smaller): ${listed}${more}.`
        );
        return notes;
    }
    notes.push(`Checkout bundle: ${summary}.`);
    return notes;
};

module.exports = checkConfig;
module.exports.readPrevious = readPrevious;
module.exports.CORE_CHECKOUT_MODULES = CORE_CHECKOUT_MODULES;
