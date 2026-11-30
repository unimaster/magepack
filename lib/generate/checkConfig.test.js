const checkConfig = require('./checkConfig');

const bundle = (name, modules) => ({
    name,
    url: {},
    modules: Object.fromEntries(modules.map((m) => [m, m])),
});
const range = (prefix, n) =>
    Array.from({ length: n }, (_, i) => `${prefix}/${i}`);
const core = checkConfig.CORE_CHECKOUT_MODULES;

describe('checkConfig', () => {
    it('passes a checkout with the payment step and no previous configuration', () => {
        const notes = checkConfig(
            [bundle('common', ['jquery']), bundle('checkout', core)],
            null
        );
        expect(notes[0]).toMatch(/no previous configuration/);
    });

    it('fails when the core payment step modules are missing', () => {
        expect(() =>
            checkConfig([bundle('checkout', range('A', 10))], null)
        ).toThrow(/payment step was not collected.*place-order/);
    });

    it('counts modules moved to the common bundle as present', () => {
        expect(() =>
            checkConfig(
                [bundle('common', [core[0]]), bundle('checkout', [core[1]])],
                null
            )
        ).not.toThrow();
    });

    it('fails when a required project module is missing', () => {
        expect(() =>
            checkConfig([bundle('checkout', core)], null, {
                checkoutModules:
                    'PayPal_Braintree/js/view/payment/method-renderer/cc-form, ',
            })
        ).toThrow(/PayPal_Braintree/);
    });

    it('fails when checkout lost more than 5% of the previous modules', () => {
        const previous = [bundle('checkout', core.concat(range('M', 98)))];
        const current = [bundle('checkout', core.concat(range('M', 90)))];
        expect(() => checkConfig(current, previous)).toThrow(
            /lost 8.*M\/90.*--allow-smaller/
        );
    });

    it('writes a smaller checkout with --allow-smaller and says so', () => {
        const previous = [bundle('checkout', core.concat(range('M', 98)))];
        const current = [bundle('checkout', core.concat(range('M', 90)))];
        const notes = checkConfig(current, previous, { allowSmaller: true });
        expect(notes[0]).toMatch(/allowed by --allow-smaller/);
    });

    it('accepts a small loss and new modules', () => {
        const previous = [bundle('checkout', core.concat(range('M', 98)))];
        const current = [
            bundle('checkout', core.concat(range('M', 95), range('N', 5))),
        ];
        expect(checkConfig(current, previous)[0]).toMatch(/lost 3\./);
    });

    it('does not compare with a previous checkout that had no payment step', () => {
        const previous = [bundle('checkout', range('Home', 200))];
        const notes = checkConfig([bundle('checkout', core)], previous);
        expect(notes[0]).toMatch(/previous configuration had no payment step/);
    });

    it('ignores the query string in bundle names and configs without checkout', () => {
        expect(checkConfig([bundle('cms?__magepack=1', ['a'])], null)).toEqual(
            []
        );
    });
});
