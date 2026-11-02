const fs = require('fs');
const path = require('path');
const { stringify } = require('javascript-stringify');
const terser = require('terser');
const cssMinify = require('css-minify');
const postcss = require('postcss')
const cssnano = require('cssnano')
const gzipSize = require('gzip-size');

const logger = require('./utils/logger');
const getLocales = require('./bundle/getLocales');
const pathResolver = require('./bundle/pathResolver');
const checkMinifyOn = require('./bundle/checkMinifyOn');
const moduleWrapper = require('./bundle/moduleWrapper');
const modulePathMapper = require('./bundle/moduleMapResolver');

module.exports = async (bundlingConfigPath, localesGlobPattern) => {
    const bundlingConfigRealPath = path.resolve(bundlingConfigPath);
    let isMinifyOn = true;
    logger.info(`Using bundling config from "${bundlingConfigRealPath}".`);

    const bundlingConfig = require(bundlingConfigRealPath);

    const localesPaths = getLocales(localesGlobPattern);

    localesPaths.forEach((localePath) => {
        logger.info(`Creating bundles for "${localePath}".`);

        bundlingConfig.forEach((bundle) => {
            const bundleName = bundle.name;

            logger.debug(`Creating bundle "${bundleName}".`);

            Object.keys(bundle.modules).forEach((type) => {


                const bundlePath = pathResolver.getBundlePath(
                    localePath,
                    bundleName,
                    isMinifyOn
                ) + '.' + type;

                console.log(bundlePath);

                // console.log(bundle);
                let bundleContents = '';
                const bundledModules = [];

                for (let moduleName in bundle.modules[type]) {
                    try {
                        let moduleContents = fs.readFileSync(moduleName, {
                            encoding: 'utf8',
                        });

                        bundleContents += moduleContents + '\n';
                        bundledModules.push(moduleName);
                    } catch (error) {
                        logger.debug(
                            `Module "${moduleName}", not found under "${moduleName}".`
                        );
                    }
                }

                logger.debug(`Bundle "${bundleName}" "${type}" collected.`);

                if (isMinifyOn) {
                    logger.debug(`Minifying "${bundleName}" bundle.`);

                    if (type === 'js') {
                        const { code, error: minificationError } = terser.minify(
                            bundleContents,
                            {
                                output: {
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
                            }
                        );

                        if (minificationError) {
                            logger.error(minificationError);
                        }

                        bundleContents = code;
                    } else {
                        // cssMinify(bundleContents);
                    }

                    logger.debug(`Bundle "${bundleName}" minified.`);
                }

                logger.debug(
                    `Writing "${bundleName}" bundle and configuration to disk.`
                );

                const bundlePathDir = path.dirname(bundlePath);
                if (!fs.existsSync(bundlePathDir)) {
                    fs.mkdirSync(path.dirname(bundlePath), { recursive: true });
                }

                fs.writeFileSync(bundlePath, bundleContents);

                const bundleOptions = {
                    bundles: {
                        [`bundles/bundle-${bundleName}`]: bundledModules,
                    },
                };

                // const bundleConfigPath = pathResolver.getBundleConfigPath(
                //     localePath,
                //     bundleName,
                //     isMinifyOn
                // );
                //
                // const bundleConfigPathDir = path.dirname(bundleConfigPath);
                // if (!fs.existsSync(bundleConfigPathDir)) {
                //     fs.mkdirSync(bundleConfigPathDir, { recursive: true });
                // }
                //
                // fs.writeFileSync(
                //     bundleConfigPath,
                //     `requirejs.config(${stringify(bundleOptions)});`
                // );

                const bundleSize = Math.round(bundleContents.length / 1024) + ' kB';
                const gzipedSize =
                    Math.round(gzipSize.sync(bundleContents) / 1024) + ' kB';

                logger.success(
                    `Generated bundle "${bundleName}"`.padEnd(30) +
                    `- ${bundleSize} (${gzipedSize} gz).`
                );
            });
        });
    });
};
