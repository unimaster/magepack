const vm = require('vm');
const appendModule = require('./appendModule');

// UMD-style module that ends without a semicolon (like jquery.magnific-popup).
const moduleWithoutSemicolon = 'window.first = (function(){ return 1 })';
// Anonymous AMD wrapper starting with a parenthesis (like jquery-ui modules).
const moduleStartingWithParen =
    '(function(e){ window.second = e || 2 })(function(){ return 2 })';

describe('appendModule', () => {
    it('keeps a module that starts with "(" from being called as a function of the previous one', () => {
        let bundle = '';
        bundle = appendModule(bundle, moduleWithoutSemicolon);
        bundle = appendModule(bundle, moduleStartingWithParen);

        const sandbox = { window: {} };

        expect(() => vm.runInNewContext(bundle, sandbox)).not.toThrow();
        expect(typeof sandbox.window.first).toBe('function');
        expect(sandbox.window.second).toBeDefined();
    });

    it('shows the failure it prevents: plain newline joining throws', () => {
        const joinedWithNewlineOnly =
            moduleWithoutSemicolon + '\n' + moduleStartingWithParen + '\n';

        expect(() =>
            vm.runInNewContext(joinedWithNewlineOnly, { window: {} })
        ).toThrow();
    });

    it('does not change a module that already ends with a semicolon', () => {
        const bundle = appendModule('', 'window.third = 3;');
        const sandbox = { window: {} };

        vm.runInNewContext(bundle, sandbox);

        expect(sandbox.window.third).toBe(3);
    });

    it('keeps a module ending with a line comment from swallowing the separator', () => {
        let bundle = appendModule('', 'window.a = 1 // trailing comment');
        bundle = appendModule(bundle, '(function(){ window.b = 2 })()');
        const sandbox = { window: {} };

        expect(() => vm.runInNewContext(bundle, sandbox)).not.toThrow();
        expect(sandbox.window.b).toBe(2);
    });
});
