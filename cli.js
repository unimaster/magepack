#!/usr/bin/env node

const program = require('commander');
const logger = require('./lib/utils/logger');
const version = require('./package.json').version;

program.name('magepack').usage('[generate|bundle] <options...>');

program
    .version(version, '-v, --version', 'Output the current version.')
    .helpOption('-h, --help', 'Show this command summary.')
    .addHelpCommand(false);

program
    .command('generate')
    .description(
        'Generate optimization configuration based on given page URLs.'
    )
    .requiredOption('--home-url <url>', 'CMS page URL.')
    .requiredOption('--category-url <url>', 'Category page URL.')
    .requiredOption('--product-url <url>', 'Product page URL.')
    .option('--search-url <url>', 'Search page URL.')
    .option('-p, --pages <user>', 'Comma separated pages.')
    // .option('-u, --auth-username <user>', 'Basic authentication username.')
    // .option('-p, --auth-password <password>', 'Basic authentication password.')
    .option('-d, --debug', 'Enable logging of debugging information.')
    .option('-h, --headless', "Don't use headless.", false)
    .option('-e, --excl-mods <items>', 'Exclude modules.')
    .option(
        '-l, --load-ext <items>',
        'Load external urls including text (comma separated).'
    )
    .option(
        '-c, --config <path>',
        'Configuration file path.',
        'magepack.config.js'
    )
    .option(
        '--checkout-modules <items>',
        'Modules the checkout bundle must contain, besides the core payment step (comma separated).'
    )
    .option(
        '--allow-smaller',
        'Write the configuration even if checkout lost more than 5% of the modules of the previous one.',
        false
    )
    .action((config) => {
        logger.level = 3;
        if (config.debug) {
            logger.level = 5;
        }

        // A failed generation must fail the command (exit code 1), otherwise a
        // deploy goes on as if the configuration had been written.
        require('./lib/generate')(config).catch((err) => {
            logger.error(err);
            process.exitCode = 1;
        });
    });

program
    .command('bundle')
    .description('Bundle JavaScript files using given configuration file.')
    .option(
        '-c, --config <path>',
        'Configuration file path.',
        'magepack.config.js'
    )
    .option('-t, --theme <path>', 'Website theme.', null)
    .option('-g, --glob <path>', 'Glob pattern of themes to bundle.')
    .option('-d, --debug', 'Enable logging of debugging information.')
    .action((config) => {
        if (config.debug) {
            logger.level = 5;
        }

        // Same as generate: a failed bundling must fail the command.
        require('./lib/bundle')(config).catch((err) => {
            logger.error(err);
            process.exitCode = 1;
        });
    });

program.parse(process.argv);
