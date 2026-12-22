const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { RojoResolver } = require("..");

function fixture(t) {
	const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "rojo-cycle-")));
	t.after(() => fs.rmSync(root, { recursive: true, force: true }));
	function project(name, tree) {
		const file = path.join(root, name);
		fs.writeFileSync(file, JSON.stringify({ name: "Project", tree }));
		return file;
	}
	return { root, project };
}

function recursive(target) {
	return { message: `RojoResolver: Recursive path "${target}"` };
}

test("a default project pointing to its own directory reports the recursive project", t => {
	const { project } = fixture(t);
	const entry = project("default.project.json", { $path: "." });
	assert.throws(() => RojoResolver.fromPath(entry), recursive(entry));
});

test("mutually recursive project files report the first repeated project", t => {
	const { project } = fixture(t);
	const entry = project("a.project.json", { Nested: { $path: "b.project.json" } });
	project("b.project.json", { Loop: { $path: "a.project.json" } });
	assert.throws(() => RojoResolver.fromPath(entry), recursive(entry));
});

test("a completed project can be revisited at a second mount", t => {
	const { root, project } = fixture(t);
	const child = project("child.project.json", { $path: "module.luau" });
	const resolver = RojoResolver.fromTree(root, { First: { $path: child }, Second: { $path: child } });
	assert.deepEqual(resolver.getWarnings(), []);
	assert.deepEqual(resolver.getRbxPathFromFilePath(path.join(root, "module.luau")), ["Second"]);
});

test("a directory link back to an ancestor reports the repeated directory", t => {
	const { root } = fixture(t);
	fs.mkdirSync(path.join(root, "child"));
	fs.symlinkSync(root, path.join(root, "child", "back"), "junction");
	assert.throws(() => RojoResolver.fromTree(root, { Mapped: { $path: "." } }), recursive(root));
});

test("a discovered project cannot mount the directory being scanned", t => {
	const { root, project } = fixture(t);
	project("nested.project.json", { Loop: { $path: "." } });
	assert.throws(() => RojoResolver.fromTree(root, { Original: { $path: "." } }), recursive(root));
});

test("a JSON module pointing at the active config is a leaf", t => {
	const { project } = fixture(t);
	const entry = project("custom.json", { Data: { $path: "custom.json" } });
	const resolver = RojoResolver.fromPath(entry);
	assert.deepEqual(resolver.getRbxPathFromFilePath(entry), ["Data"]);
});
