const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { RojoResolver, RbxType } = require("../out/RojoResolver.js");

function project(t, syncRules, extra = {}, files = {}) {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "resolver-"));
	t.after(() => fs.rmSync(root, { recursive: true, force: true }));
	const tree = { $className: "Folder", $path: "src" };
	fs.mkdirSync(path.join(root, "src"));
	for (const [input, value] of Object.entries({
		"default.project.json": { name: "example", tree, syncRules, ...extra },
		...files,
	})) {
		const file = path.resolve(root, input);
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, typeof value === "string" ? value : JSON.stringify(value));
	}
	const resolver = RojoResolver.fromPath(path.join(root, "default.project.json"));
	assert.deepEqual(resolver.getWarnings(), []);
	return (relative, expected, type) => {
		const file = path.resolve(root, relative);
		assert.deepEqual(resolver.getRbxPathFromFilePath(file), expected, relative);
		if (type !== undefined) assert.equal(resolver.getRbxTypeFromFilePath(file), type, relative);
	};
}

const server = { pattern: "*.special.luau", use: "serverScript", suffix: ".special.luau" };

test("a custom suffix and script type override the extension, including for future files", t => {
	const check = project(t, [server]);
	check("src/example.special.luau", ["example"], RbxType.Script);
	check("src/sub/project.special.luau", ["sub", "project"], RbxType.Script);
	check("src/sub/normal.luau", ["sub", "normal"], RbxType.ModuleScript);
});

test("the first matching rule wins and excluded files fall through", t => {
	const check = project(t, [
		{ pattern: "src/feature/*.luau", exclude: "src/feature/shared/*", use: "clientScript" },
		server,
	]);
	check("src/feature/a.special.luau", ["feature", "a.special"], RbxType.LocalScript);
	check("src/feature/shared/b.special.luau", ["feature", "shared", "b"], RbxType.Script);
	check("src/other/c.special.luau", ["other", "c"], RbxType.Script);
	check("src/feature/shared/default.client.luau", ["feature", "shared", "default"], RbxType.LocalScript);
});

test("rules see the original extension and unmatched suffixes preserve the full name", t => {
	const check = project(t, [
		{ pattern: "*.lua", use: "pluginScript" },
		{ pattern: "*.{custom,other}", use: "legacyClientScript", suffix: ".custom" },
		{ pattern: "*.server.luau", use: "moduleScript" },
	]);
	check("src/first.lua", ["first"], RbxType.Script);
	check("src/second.luau", ["second"], RbxType.ModuleScript);
	check("src/client.custom", ["client"], RbxType.LocalScript);
	check("src/client.other", ["client.other"], RbxType.LocalScript);
	check("src/start.server.luau", ["start.server"], RbxType.ModuleScript);
});

test("ignore removes paths and does not mistake a custom file named init for a directory", t => {
	const check = project(t, [
		{ pattern: "*.luau", use: "ignore" },
		{ pattern: "*.special", use: "serverScript" },
	]);
	check("src/skip.server.luau", undefined);
	check("src/lib/init.luau", ["lib"], RbxType.ModuleScript);
	check("src/lib/init.special", ["lib", "init"], RbxType.Script);
});

test("explicit mounts keep their configured instance name", t => {
	const check = project(
		t,
		[
			{ pattern: "*.data", use: "serverScript" },
			{ pattern: "*.lua", use: "ignore" },
		],
		{ tree: { Server: { $path: "src/main.data" }, Skip: { $path: "src/ignore.lua" } } },
		{ "src/main.data": "return 1", "src/ignore.lua": "return 2" },
	);
	check("src/main.data", ["Server"], RbxType.Script);
	check("src/ignore.lua", undefined);
});

test("a nested project replaces outer rules and resolves globs from its own directory", t => {
	const check = project(
		t,
		[server],
		{},
		{
			"src/Sub/default.project.json": {
				name: "Sub",
				tree: { $path: "code" },
				syncRules: [{ pattern: "code/*.special.luau", use: "clientScript" }],
			},
			"src/Other/default.project.json": { name: "Other", tree: { $path: "code" } },
		},
	);
	check("src/Sub/code/run.special.luau", ["Sub", "run.special"], RbxType.LocalScript);
	check("src/Other/code/run.special.luau", ["Other", "run.special"], RbxType.ModuleScript);
	check("src/run.special.luau", ["run"], RbxType.Script);
});

test("RunContext scripts and explicitly legacy clients respect the selected class", t => {
	const check = project(
		t,
		[
			{ pattern: "*.current", use: "clientScript" },
			{ pattern: "*.legacy", use: "legacyClientScript" },
			{ pattern: "*.rc", use: "runContextClientScript" },
		],
		{ emitLegacyScripts: false },
	);
	check("src/ui.current", ["ui"], RbxType.Script);
	check("src/ui.legacy", ["ui"], RbxType.LocalScript);
	check("src/ui.rc", ["ui"], RbxType.Script);
});

test("unchanged default naming and init handling without syncRules", t => {
	const check = project(t, undefined);
	check("src/hello.server.lua", ["hello"], RbxType.Script);
	check("src/hello.client.luau", ["hello"], RbxType.LocalScript);
	check("src/dir/init.server.luau", ["dir"], RbxType.Script);
	check("src/data.json", ["data"], RbxType.ModuleScript);
});

test("an empty glob does not throw and a catch-all rule leaves the mount point intact", t => {
	const check = project(t, [
		{ pattern: "", use: "ignore" },
		{ pattern: "*", use: "clientScript" },
	]);
	check("src", []);
	check("src/main.luau", ["main"], RbxType.LocalScript);
});

test("project-relative globs do not affect a sibling directory outside the project", t => {
	const check = project(
		t,
		[],
		{ tree: { Sub: { $path: "src/sub.project.json" } } },
		{
			"src/sub.project.json": { name: "Sub", tree: { $path: "../other" }, syncRules: [server] },
		},
	);
	check("other/module.special.luau", ["Sub", "module.special"], RbxType.ModuleScript);
});

test("a suffix can remove the full file name or leave it unchanged", t => {
	const check = project(t, [
		{ pattern: "*.luau", suffix: "exact.luau", use: "serverScript" },
		{ pattern: "*.data", suffix: "", use: "moduleScript" },
	]);
	check("src/exact.luau", [""], RbxType.Script);
	check("src/other.luau", ["other.luau"], RbxType.Script);
	check("src/all.data", ["all.data"], RbxType.ModuleScript);
});

test("globs use the syntax of Rojo's globset crate", t => {
	// [pattern, matching files, other files], all confirmed with globset 0.4.18
	const cases = [
		["src/[!a].luau", ["c"], ["a"]],
		["src/[^a].luau", ["c"], ["a"]],
		["src/[a-c].luau", ["b"], ["d"]],
		["src/[a-c-e].luau", ["d"], ["f"]],
		["src/*(1).luau", ["a(1)"], ["a1"]],
		["src/(a|b).luau", ["(a|b)"], ["a"]],
		["src/@(a).luau", ["@(a)"], ["a"]],
		["src/{1..3}.luau", ["1..3"], ["2"]],
		["src/{a,{b,c}}.luau", ["a", "c"], ["d"]],
		["src/a{.x,}.luau", ["a.x"], ["a"]],
		["src/[[:alpha:]].luau", [], ["a"]],
		["src/**/a.luau", ["a", "x/y/a"], ["ba"]],
		["**/x/*.luau", ["x/a", "x/y/a"], ["a"]],
		["src/a**.luau", ["ab", "a/b"], ["b"]],
		["./src/a.luau", [], ["a"]],
		["!src/a.luau", [], ["a", "b"]],
	];
	for (const [pattern, matching, others] of cases) {
		const check = project(t, [{ pattern, use: "serverScript" }]);
		for (const name of matching) check(`src/${name}.luau`, name.split("/"), RbxType.Script);
		for (const name of others) check(`src/${name}.luau`, name.split("/"), RbxType.ModuleScript);
	}
});

test("a backslash escapes the next character", { skip: path.sep === "\\" }, t => {
	const check = project(t, [{ pattern: "src/\\[a\\].luau", use: "serverScript" }]);
	check("src/[a].luau", ["[a]"], RbxType.Script);
	check("src/a.luau", ["a"], RbxType.ModuleScript);
});

test("a pattern that Rojo rejects is reported without breaking default paths", t => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "resolver-"));
	t.after(() => fs.rmSync(root, { recursive: true, force: true }));
	fs.mkdirSync(path.join(root, "src"));
	for (const pattern of ["src/[a.luau", "src/{a,b.luau", "src/a}.luau", "src/[c-a].luau"]) {
		const config = { name: "example", tree: { $path: "src" }, syncRules: [{ pattern, use: "serverScript" }] };
		fs.writeFileSync(path.join(root, "default.project.json"), JSON.stringify(config));
		const resolver = RojoResolver.fromPath(path.join(root, "default.project.json"));
		assert.match(resolver.getWarnings().join(), /Invalid configuration! Invalid glob/, pattern);
		assert.deepEqual(resolver.getRbxPathFromFilePath(path.join(root, "src/a.luau")), ["a"]);
	}
});
