import { defineConfig } from "vitest/config";

export default defineConfig({
    // test/util.ts uses a legacy decorator; oxc cannot lower standard decorators
    oxc: { decorator: { legacy: true } },
    test: {
        globals: true,
        include: ["test/**/*.spec.ts"],
        setupFiles: ["test/setup.ts"],
        coverage: {
            provider: "v8",
            include: ["src/**/*"],
            exclude: ["src/lualib/**/*", "src/tstl.ts"],
        },
    },
});
