/**
 * Tells if given module is present in all given bundles except the checkout one.
 *
 * @param {object[]} bundles List of all bundles.
 * @param {string} moduleName Module name to check.
 */
const isCommonModule = (bundles, type, moduleName) =>
    !bundles.some(
        (bundle) => {
            return !bundle.modules[type][moduleName] //!['checkout'].includes(bundle.name) &&
        }

    );

/**
 * Extract common modules from given bundles to a separate one that will be loaded on every page.
 * @param {object[]} bundles List of all collected bundles.
 */
const extractCommonBundle = (bundles) => {
    if (bundles.length <= 1) {
        return bundles;
    }

    const commonModules = {
        css: {},
        js: {}
    };

    /**
     * Add modules that are in every bundle to commons.
     */
    bundles.forEach((bundle) => {
        Object.keys(bundle.modules).forEach((type) => {
            Object.keys(bundle.modules[type]).forEach((moduleName) => {
                if (isCommonModule(bundles, type, moduleName)) {
                    commonModules[type][moduleName] = bundle.modules[type][moduleName];
                    delete bundle.modules[type][moduleName];
                }
            });
        });
    });

    /**
     * Remove commons modules from every bundle.
     */
    Object.keys(commonModules).forEach((type) => {
        Object.keys(commonModules[type]).forEach((moduleName) => {
            bundles.forEach((bundle) => {
                delete bundle.modules[type][moduleName];
            });
        });
    });


    bundles.unshift({
        name: 'common',
        modules: commonModules,
    });

    return bundles;
};

module.exports = extractCommonBundle;
