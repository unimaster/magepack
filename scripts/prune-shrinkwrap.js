#!/usr/bin/env node
/**
 * Keeps npm-shrinkwrap.json free of development-only packages.
 *
 * npm 6 (Node 14, the production servers) installs every entry of a shipped
 * shrinkwrap on `npm install -g`, development ones included (eslint, jest...).
 * Any `npm install` in this repository writes them back, so:
 *   node scripts/prune-shrinkwrap.js          removes them (run after npm install)
 *   node scripts/prune-shrinkwrap.js --check  fails if any is there (prepack)
 *
 * In the legacy "dependencies" section, read by npm 6, "devOptional" (unknown
 * to npm 6) becomes "optional": these packages are needed only by the optional
 * puppeteer.
 */
const fs = require('fs');
const path = require('path');

const file = path.join(__dirname, '..', 'npm-shrinkwrap.json');
const check = process.argv.includes('--check');
const lock = JSON.parse(fs.readFileSync(file, 'utf8'));
const found = [];

for (const key of Object.keys(lock.packages || {})) {
    if (key && lock.packages[key].dev) {
        found.push(key);
        delete lock.packages[key];
    }
}
if (lock.packages && lock.packages[''] && lock.packages[''].devDependencies) {
    found.push('devDependencies of the root package');
    delete lock.packages[''].devDependencies;
}

const walk = (deps, prefix) => {
    for (const name of Object.keys(deps || {})) {
        const entry = deps[name];
        if (entry.dev) {
            found.push(`${prefix}${name}`);
            delete deps[name];
            continue;
        }
        if (entry.devOptional) {
            found.push(`${prefix}${name} (devOptional)`);
            delete entry.devOptional;
            entry.optional = true;
        }
        walk(entry.dependencies, `${prefix}${name}/`);
    }
};
walk(lock.dependencies, '');

if (check) {
    if (found.length) {
        console.error(
            `npm-shrinkwrap.json has ${
                found.length
            } development entries (${found
                .slice(0, 5)
                .join(', ')}...): run node scripts/prune-shrinkwrap.js`
        );
        process.exit(1);
    }
    process.exit(0);
}

fs.writeFileSync(file, JSON.stringify(lock, null, 4) + '\n');
console.log(
    `npm-shrinkwrap.json: ${found.length} development entries cleaned.`
);
