const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { RojoResolver } = require("../out/RojoResolver");

test("directory scans skip broken links and follow live links", t => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "rojo-resolver-"));
	t.after(() => fs.rmSync(root, { recursive: true, force: true }));
	const source = path.join(root, "src");
	const target = path.join(root, "target");
	fs.mkdirSync(source);
	fs.mkdirSync(target);
	fs.writeFileSync(
		path.join(target, "default.project.json"),
		JSON.stringify({ name: "Mounted", tree: { $path: "out" } }),
	);
	fs.mkdirSync(path.join(target, "out"));
	fs.writeFileSync(path.join(target, "out", "init.luau"), "return 1");

	const missing = path.join(root, "missing");
	fs.mkdirSync(missing);
	fs.symlinkSync(missing, path.join(source, "pending"), "junction");
	fs.symlinkSync(target, path.join(source, "live"), "junction");
	fs.rmdirSync(missing);

	const resolver = RojoResolver.fromTree(root, { $path: "src" });
	assert.deepEqual(resolver.getRbxPathFromFilePath(path.join(source, "live", "out", "init.luau")), ["Mounted"]);
	assert.deepEqual(resolver.getWarnings(), []);
});

test("a dangling default project does not hide other project files", t => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "rojo-resolver-"));
	t.after(() => fs.rmSync(root, { recursive: true, force: true }));
	const source = path.join(root, "src");
	fs.mkdirSync(source);
	fs.mkdirSync(path.join(source, "out"));
	fs.writeFileSync(path.join(source, "out", "init.luau"), "return 1");
	fs.writeFileSync(
		path.join(source, "child.project.json"),
		JSON.stringify({ name: "Child", tree: { $path: "out" } }),
	);
	fs.symlinkSync(path.join(root, "missing"), path.join(source, "default.project.json"), "junction");

	for (const [base, expected] of [
		[source, ["Child"]],
		[root, ["src", "Child"]],
	]) {
		const resolver = RojoResolver.synthetic(base);
		assert.deepEqual(resolver.getRbxPathFromFilePath(path.join(source, "out", "init.luau")), expected);
		assert.deepEqual(resolver.getWarnings(), []);
	}
});
