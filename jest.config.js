/** @type {Partial<import("@jest/types").Config.DefaultOptions>} */
module.exports = {
    testMatch: ["**/test/**/*.spec.ts"],
    collectCoverageFrom: [
        "<rootDir>/src/**/*",
        "!<rootDir>/src/lualib/**/*",
        // https://github.com/facebook/jest/issues/5274
        "!<rootDir>/src/tstl.ts",
    ],
    watchPathIgnorePatterns: ["cli/watch/[^/]+$", "src/lualib"],

    setupFilesAfterEnv: ["<rootDir>/test/setup.ts"],
    testEnvironment: "node",
    testRunner: "jest-circus/runner",
    transformIgnorePatterns: ["/node_modules/(?!typescript/)"],
    transform: {
        "^.+\\.tsx?$": [
            "@swc/jest",
            {
                jsc: {
                    parser: { syntax: "typescript", decorators: true },
                    target: "es2020",
                    transform: { useDefineForClassFields: false },
                },
                module: { type: "commonjs" },
            },
        ],
        "^.+\\.jsx?$": [
            "@swc/jest",
            {
                jsc: {
                    parser: { syntax: "ecmascript" },
                    target: "es2020",
                    transform: { useDefineForClassFields: false },
                },
                module: { type: "commonjs" },
            },
        ],
    },
};
