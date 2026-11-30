const fs = require('fs');
const path = require('path');
const { stringify } = require('javascript-stringify');
const terser = require('terser');
const gzipSize = require('gzip-size');

const logger = require('./utils/logger');
const getLocales = require('./bundle/getLocales');
const pathResolver = require('./bundle/pathResolver');
const checkMinifyOn = require('./bundle/checkMinifyOn');
const moduleWrapper = require('./bundle/moduleWrapper');
const modulePathMapper = require('./bundle/moduleMapResolver');

module.exports = async (bundlingConfig, localesGlobPattern) => {
    console.log(bundlingConfig.config);

    const bundlingConfigRealPath = path.resolve(bundlingConfig.config);

    logger.info(`Using bundling config from "${bundlingConfigRealPath}".`);

    const bundlingConfigFile = require(bundlingConfigRealPath);
    const localesPaths = getLocales(localesGlobPattern, bundlingConfig.theme);

    const isMinifyOn = checkMinifyOn(localesPaths);
    // Sequential on purpose: terser 5 minifies asynchronously, and a failed
    // bundle must stop the run before the next bundle is written.
    for (const localePath of localesPaths) {
        logger.info(`Creating bundles for "${localePath}".`);

        for (const bundle of bundlingConfigFile) {
            const bundleName = bundle.name;

            logger.debug(`Creating bundle "${bundleName}".`);

            const bundlePath = pathResolver.getBundlePath(
                localePath,
                bundleName,
                isMinifyOn
            );

            const pathMapper = modulePathMapper(localePath, isMinifyOn);

            let bundleContents = '';
            const bundledModules = [];
            // Where each module starts in the joined bundle, to name the module
            // when minification fails at some position of a multi-megabyte bundle.
            const moduleOffsets = [];

            logger.debug(`Collecting modules for "${bundleName}".`);

            for (const moduleName in bundle.modules) {
                const modulePath = pathMapper(
                    pathResolver.getModuleRealPath(
                        moduleName,
                        bundle.modules[moduleName],
                        isMinifyOn
                    )
                );

                logger.debug(`Loading "${moduleName}" from "${modulePath}".`);

                try {
                    let moduleContents = fs.readFileSync(modulePath, {
                        encoding: 'utf8',
                    });

                    if (moduleWrapper.isText(modulePath)) {
                        moduleContents = moduleWrapper.wrapText(
                            moduleName,
                            moduleContents
                        );
                    } else if (moduleWrapper.isNonAmd(moduleContents)) {
                        moduleContents = moduleWrapper.wrapNonAmd(
                            moduleName,
                            moduleContents
                        );
                    } else if (moduleWrapper.isAnonymousAmd(moduleContents)) {
                        moduleContents = moduleWrapper.wrapAnonymousAmd(
                            moduleName,
                            moduleContents
                        );
                    }

                    // console.log(modulePath);
                    // console.log(moduleContents);

                    moduleOffsets.push({
                        start: bundleContents.length,
                        name: moduleName,
                        path: modulePath,
                    });
                    bundleContents += moduleContents + '\n';
                    bundledModules.push(moduleName);
                } catch (error) {
                    logger.debug(
                        `Module "${moduleName}", not found under "${modulePath}".`
                    );
                }
            }

            logger.debug(`Bundle "${bundleName}" collected.`);

            if (isMinifyOn) {
                logger.debug(`Minifying "${bundleName}" bundle.`);

                let code;
                try {
                    ({ code } = await terser.minify(bundleContents, {
                        format: {
                            comments: false,
                        },
                        mangle: {
                            reserved: [
                                '$',
                                'jQuery',
                                'define',
                                'require',
                                'exports',
                            ],
                        },
                    }));
                } catch (minificationError) {
                    // terser 4 returned the error and an undefined bundle; terser 5
                    // throws. Name the bundle and the module that holds the error
                    // position, otherwise it cannot be found in the joined bundle.
                    const pos = minificationError.pos;
                    let where = '';
                    if (typeof pos === 'number') {
                        const failed = moduleOffsets
                            .filter((offset) => offset.start <= pos)
                            .pop();
                        if (failed) {
                            const lines = bundleContents
                                .slice(failed.start, pos)
                                .split('\n');
                            where = ` in module "${failed.name}" (${
                                failed.path
                            }, line ${lines.length}, column ${
                                lines[lines.length - 1].length
                            })`;
                        }
                    }
                    throw new Error(
                        `Minifying bundle "${bundleName}" in "${localePath}" failed${where}: ${minificationError.message}`
                    );
                }

                bundleContents = code;

                logger.debug(`Bundle "${bundleName}" minified.`);
            }

            logger.debug(
                `Writing "${bundleName}" bundle and configuration to disk.`
            );

            const bundlePathDir = path.dirname(bundlePath);
            if (!fs.existsSync(bundlePathDir)) {
                fs.mkdirSync(path.dirname(bundlePath), { recursive: true });
            }

            if (bundlePath === undefined) {
                console.log(localePath, bundleName);
                throw new Error('Bundle path is undefined');
            }

            if (bundleContents === undefined) {
                console.log(bundlePath);
                throw new Error('Bundle contents is undefined');
            }

            fs.writeFileSync(bundlePath, bundleContents);

            const bundleOptions = {
                bundles: {
                    [`magepack/bundle-${bundleName}`]: bundledModules,
                },
            };

            const bundleConfigPath = pathResolver.getBundleConfigPath(
                localePath,
                bundleName,
                isMinifyOn
            );

            const bundleConfigPathDir = path.dirname(bundleConfigPath);
            if (!fs.existsSync(bundleConfigPathDir)) {
                fs.mkdirSync(bundleConfigPathDir, { recursive: true });
            }

            fs.writeFileSync(
                bundleConfigPath,
                `requirejs.config(${stringify(bundleOptions)});`
            );

            const bundleSize = Math.round(bundleContents.length / 1024) + ' kB';
            const gzipedSize =
                Math.round(gzipSize.sync(bundleContents) / 1024) + ' kB';

            logger.success(
                `Generated bundle "${bundleName}"`.padEnd(30) +
                    `- ${bundleSize} (${gzipedSize} gz).`
            );
        }
    }
};
