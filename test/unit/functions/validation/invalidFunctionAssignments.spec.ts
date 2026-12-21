import {
    unsupportedOverloadAssignment,
    unsupportedNoSelfFunctionConversion,
    unsupportedSelfFunctionConversion,
} from "../../../../src/transformation/utils/diagnostics";
import * as util from "../../../util";
import {
    invalidTestFunctionAssignments,
    invalidTestFunctionCasts,
    invalidTestMethodAssignments,
} from "./functionPermutations";

test.each(invalidTestFunctionAssignments)(
    "Invalid function variable declaration (%j)",
    (testFunction, functionType, isSelfConversion) => {
        util.testModule`
            ${testFunction.definition ?? ""}
            const fn: ${functionType} = ${testFunction.value};
        `.expectDiagnosticsToMatchSnapshot(
            [isSelfConversion ? unsupportedSelfFunctionConversion.code : unsupportedNoSelfFunctionConversion.code],
            true
        );
    }
);

test.each(invalidTestMethodAssignments)(
    "Invalid object with method variable declaration (%j, %j)",
    (testFunction, functionType, isSelfConversion) => {
        util.testModule`
            ${testFunction.definition ?? ""}
            const obj: { fn: ${functionType} } = {fn: ${testFunction.value}};
        `.expectDiagnosticsToMatchSnapshot(
            [isSelfConversion ? unsupportedSelfFunctionConversion.code : unsupportedNoSelfFunctionConversion.code],
            true
        );
    }
);

test.each(invalidTestFunctionAssignments)(
    "Invalid function assignment (%j)",
    (testFunction, functionType, isSelfConversion) => {
        util.testModule`
            ${testFunction.definition ?? ""}
            let fn: ${functionType};
            fn = ${testFunction.value};
        `.expectDiagnosticsToMatchSnapshot(
            [isSelfConversion ? unsupportedSelfFunctionConversion.code : unsupportedNoSelfFunctionConversion.code],
            true
        );
    }
);

test.each(invalidTestMethodAssignments)(
    "Invalid object with method assignment (%j, %j, %j)",
    (testFunction, functionType, isSelfConversion) => {
        util.testModule`
            ${testFunction.definition ?? ""}
            let obj: { fn: ${functionType} };
            obj = {fn: ${testFunction.value}};
        `.expectDiagnosticsToMatchSnapshot(
            [isSelfConversion ? unsupportedSelfFunctionConversion.code : unsupportedNoSelfFunctionConversion.code],
            true
        );
    }
);

test.each(invalidTestFunctionCasts)("Invalid function assignment with cast (%j)", (testFunction, castedFunction) => {
    util.testModule`
        ${testFunction.definition ?? ""}
        let fn: typeof ${testFunction.value};
        fn = ${castedFunction};
    `.expectDiagnosticsToMatchSnapshot(
        [unsupportedNoSelfFunctionConversion.code, unsupportedSelfFunctionConversion.code],
        true
    );
});

test.each(invalidTestFunctionCasts)(
    "Invalid object with method assignment with cast (%j, %j, %j)",
    (testFunction, castedFunction, isSelfConversion) => {
        util.testModule`
            ${testFunction.definition ?? ""}
            let obj: { fn: typeof ${testFunction.value} };
            obj = {fn: ${castedFunction}};
        `.expectDiagnosticsToMatchSnapshot(
            isSelfConversion
                ? [unsupportedSelfFunctionConversion.code, unsupportedNoSelfFunctionConversion.code]
                : [unsupportedNoSelfFunctionConversion.code, unsupportedSelfFunctionConversion.code],
            true
        );
    }
);

test.each(invalidTestFunctionAssignments)(
    "Invalid function argument (%j)",
    (testFunction, functionType, isSelfConversion) => {
        util.testModule`
            ${testFunction.definition ?? ""}
            declare function takesFunction(fn: ${functionType}): void;
            takesFunction(${testFunction.value});
        `.expectDiagnosticsToMatchSnapshot(
            [isSelfConversion ? unsupportedSelfFunctionConversion.code : unsupportedNoSelfFunctionConversion.code],
            true
        );
    }
);

test.each(invalidTestMethodAssignments)(
    "Invalid object with method argument (%j, %j, %j)",
    (testFunction, functionType, isSelfConversion) => {
        util.testModule`
            ${testFunction.definition ?? ""}
            declare function takesObjectWithMethod(obj: { fn: ${functionType} }): void;
            takesObjectWithMethod({fn: ${testFunction.value}});
        `.expectDiagnosticsToMatchSnapshot(
            [isSelfConversion ? unsupportedSelfFunctionConversion.code : unsupportedNoSelfFunctionConversion.code],
            true
        );
    }
);

test("Invalid lua lib function argument", () => {
    util.testModule`
        declare function foo(this: void, value: string): void;
        declare const a: string[];
        a.forEach(foo);
    `.expectDiagnosticsToMatchSnapshot([unsupportedSelfFunctionConversion.code], true);
});

test.each(invalidTestFunctionCasts)("Invalid function argument with cast (%j)", (testFunction, castedFunction) => {
    util.testModule`
        ${testFunction.definition ?? ""}
        declare function takesFunction(fn: typeof ${testFunction.value}): void;
        takesFunction(${castedFunction});
    `.expectDiagnosticsToMatchSnapshot(
        [unsupportedNoSelfFunctionConversion.code, unsupportedSelfFunctionConversion.code],
        true
    );
});

test.each(invalidTestFunctionAssignments)(
    "Invalid function generic argument (%j)",
    (testFunction, functionType, isSelfConversion) => {
        util.testModule`
            ${testFunction.definition ?? ""}
            declare function takesFunction<T extends ${functionType}>(fn: T): void;
            takesFunction(${testFunction.value});
        `.expectDiagnosticsToMatchSnapshot(
            [isSelfConversion ? unsupportedSelfFunctionConversion.code : unsupportedNoSelfFunctionConversion.code],
            true
        );
    }
);

test.each(invalidTestFunctionAssignments)(
    "Invalid function return (%j)",
    (testFunction, functionType, isSelfConversion) => {
        util.testModule`
            ${testFunction.definition ?? ""}
            function returnsFunction(): ${functionType} {
                return ${testFunction.value};
            }
        `.expectDiagnosticsToMatchSnapshot(
            [isSelfConversion ? unsupportedSelfFunctionConversion.code : unsupportedNoSelfFunctionConversion.code],
            true
        );
    }
);

test.each(invalidTestFunctionCasts)(
    "Invalid function return with cast (%j)",
    (testFunction, castedFunction, isSelfConversion) => {
        util.testModule`
            ${testFunction.definition ?? ""}
            function returnsFunction(): typeof ${testFunction.value} {
                return ${castedFunction};
            }
        `.expectDiagnosticsToMatchSnapshot(
            isSelfConversion
                ? [unsupportedSelfFunctionConversion.code, unsupportedNoSelfFunctionConversion.code]
                : [unsupportedNoSelfFunctionConversion.code, unsupportedSelfFunctionConversion.code],
            true
        );
    }
);

test("Invalid function tuple assignment", () => {
    util.testModule`
        interface Func { (this: void, s: string): string; }
        interface Meth { (this: {}, s: string): string; }
        declare function getTuple(): [number, Meth];
        let [i, f]: [number, Func] = getTuple();
    `.expectDiagnosticsToMatchSnapshot([2322, unsupportedNoSelfFunctionConversion.code], true);
});

test("Invalid method tuple assignment", () => {
    util.testModule`
        interface Func { (this: void, s: string): string; }
        interface Meth { (this: {}, s: string): string; }
        declare function getTuple(): [number, Func];
        let [i, f]: [number, Meth] = getTuple();
    `.expectDiagnosticsToMatchSnapshot([unsupportedSelfFunctionConversion.code], true);
});

test("Invalid interface method assignment", () => {
    util.testModule`
        interface A { fn(s: string): string; }
        interface B { fn(this: void, s: string): string; }
        declare const a: A;
        const b: B = a;
    `.expectDiagnosticsToMatchSnapshot([unsupportedNoSelfFunctionConversion.code], true);
});

test.each([
    "(this: void, s: string) => string",
    "(this: void, s1: string, s2: string) => string",
    "{(this: void, s: string): string}",
    "{(this: any, s1: string, s2: string): string}",
])("Invalid function overload assignment (%j)", assignType => {
    util.testModule`
        interface O {
            (this: any, s1: string, s2: string): string;
            (this: void, s: string): string;
        }
        declare const o: O;
        let f: ${assignType} = o;
    `.expectDiagnosticsToMatchSnapshot([unsupportedOverloadAssignment.code], true);
});

// https://github.com/TypeScriptToLua/TypeScriptToLua/issues/896
test("Does not fail on union type signatures (#896)", () => {
    util.testExpression`foo<'a'>(() => {});`
        .setTsHeader(
            `
        declare interface Events {
            a(): void;
            [key: string]: (this: void) => void;
        }      
        declare function foo<T extends 'a' | 'b'>(callback: Events[T]): void;
    `
        )
        .expectToHaveDiagnostics([unsupportedOverloadAssignment.code]);
});
