/* global window, requestIdleCallback */
const logger = require('../utils/logger');
let excludedModules = require('./excludedModules');
let excludesAppended = false;
/**
 * Collects all defined RequireJS modules on a given page.
 */
module.exports = async (page, exclMods = '') => {
    logger.debug(`Start collect modules`);
    if (exclMods && !excludesAppended) {
        excludedModules = excludedModules.concat(exclMods.split(','));
        excludesAppended = true;
    }

    /**
     * Wait for browser to be idle for a good measure.
     */
    logger.debug(`Wait for browser to be idle for a good measure.`);
    await page.evaluate(
        () =>
            new Promise((resolve) => {
                requestIdleCallback(resolve);
            })
    );

    if (!page.files) {
        /**
         * Wait another 3s for a good measure.
         */
        logger.info(`Wait another 5s for a good measure.`);
        await page.waitFor(3000);
    }

    if (!page.files) {
        throw Error('Some issue with parsing page!');
    }

    return page.files;
};
