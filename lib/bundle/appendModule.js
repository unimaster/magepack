/**
 * Appends one module's source to the bundle being assembled.
 *
 * Modules come from third-party extensions and many of them end without a
 * semicolon (for example a UMD wrapper ending in `...})`). When the next module
 * starts with a parenthesis, e.g. an anonymous AMD wrapper `(function(e){...})`,
 * JavaScript reads the two as one expression: the previous module's result gets
 * called, which throws "(intermediate value)(...) is not a function" and stops
 * the rest of the bundle from running. A newline does not end a statement in
 * that case, so an explicit `;` on its own line is placed after every module.
 *
 * @param {string} bundleContents Bundle assembled so far.
 * @param {string} moduleContents Source of the module to append.
 * @returns {string} Bundle contents with the module appended.
 */
module.exports = (bundleContents, moduleContents) =>
    bundleContents + moduleContents + '\n;\n';
