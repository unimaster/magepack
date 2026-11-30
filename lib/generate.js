const puppeteer = require('puppeteer');
const { stringify } = require('javascript-stringify');
const fs = require('fs');
const path = require('path');
const merge = require('lodash.merge');

const logger = require('./utils/logger');
const collectors = require('./generate/collector');
const extractCommonBundle = require('./generate/extractCommonBundle');
const checkConfig = require('./generate/checkConfig');
const chalk = require('chalk');

module.exports = async (generationConfig) => {
    logger.debug('Start timer');
    let $timer = Date.now();
    const browser = await puppeteer.launch({
        headless: generationConfig.headless,
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
        defaultViewport: { width: 412, height: 732 },
        ignoreHTTPSErrors: true,
    });

    let bundles = [];
    try {
        const browserContext = await browser.createIncognitoBrowserContext();

        logger.log(chalk.green(`Collecting bundle modules in the browser.`));

        for (const collectorName in collectors) {
            logger.start(`Collecting modules for bundle "${collectorName}".`);
            let collected = await collectors[collectorName](
                browserContext,
                generationConfig
            );
            if (collected) {
                if (Array.isArray(collected)) {
                    merge(bundles, collected);
                } else {
                    bundles.push(collected);
                }
            }
        }
    } finally {
        // A failed collector must not leave Chromium running: the process
        // would then never exit and only an outer `timeout` could stop it.
        logger.debug('Finished, closing the browser.');
        await browser.close().catch((err) => logger.warn(err.message));
    }

    logger.debug('Extracting common module...');

    bundles = extractCommonBundle(bundles);

    logger.success('Done, outputting following modules:');

    bundles.forEach((bundle) => {
        logger.success(
            `${bundle.name} - ${Object.keys(bundle.modules).length} items.`
        );
    });

    let bundlingConfigPath = generationConfig.config;

    // A checkout collected before its payment step rendered still looks like a
    // success; compare with what checkout needs and with the previous run
    // before the configuration is replaced.
    const previous = checkConfig.readPrevious(bundlingConfigPath);
    if (!previous && fs.existsSync(path.resolve(bundlingConfigPath))) {
        logger.warn(
            `The previous configuration ${bundlingConfigPath} cannot be read, the checkout is not compared with it.`
        );
    }
    checkConfig(bundles, previous, {
        checkoutModules: generationConfig.checkoutModules,
        allowSmaller: generationConfig.allowSmaller,
    }).forEach((note) => logger.success(note));

    // Written next to the target and renamed over it: a run stopped half way
    // (no disk space, killed) leaves the previous configuration whole.
    const target = path.resolve(bundlingConfigPath);
    const temporary = `${target}.${process.pid}.tmp`;
    try {
        fs.writeFileSync(
            temporary,
            `module.exports = ${stringify(bundles, null, '  ')}`
        );
        fs.renameSync(temporary, target);
    } catch (err) {
        try {
            fs.unlinkSync(temporary);
        } catch (ignored) {
            // nothing was written
        }
        throw err;
    }
    logger.debug('Stop timer: ' + (Date.now() - $timer));
};
