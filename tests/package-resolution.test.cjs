const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { RojoResolver } = require("../out/RojoResolver");

function fixture(t) {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "rojo-package-"));
	t.after(() => fs.rmSync(root, { recursive: true, force: true }));
	const file = (relative, contents) => {
		const target = path.join(root, relative);
		fs.mkdirSync(path.dirname(target), { recursive: true });
		fs.writeFileSync(target, contents);
		return target;
	};
	const modulePath = file("lib/out/init.luau", "return { answer = 42 }");
	const project = JSON.stringify({
		name: "lib-testing",
		tree: {
			$className: "DataModel",
			ReplicatedStorage: { lib: { $className: "Folder", out: { $path: "../../out" } } },
		},
	});
	const projectPath = file("lib/.cache/place/clean.project.json", project);
	return { root, modulePath, projectPath, file };
}

test("synthetic package resolution ignores discovered hidden cache projects", t => {
	const { root, modulePath } = fixture(t);
	assert.deepEqual(RojoResolver.syntheticPackage(root).getRbxPathFromFilePath(modulePath), [
		"lib",
		"out",
	]);
});

test("ordinary resolver discovery still honors nested configurations", t => {
	const { root, modulePath } = fixture(t);
	assert.deepEqual(RojoResolver.synthetic(root).getRbxPathFromFilePath(modulePath), [
		"lib",
		".cache",
		"place",
		"lib-testing",
		"ReplicatedStorage",
		"lib",
		"out",
	]);
});

test("package resolution still honors visible default project mounts", t => {
	const { root, modulePath, file } = fixture(t);
	file("lib/default.project.json", JSON.stringify({ name: "lib", tree: { $path: "out" } }));
	assert.deepEqual(RojoResolver.syntheticPackage(root).getRbxPathFromFilePath(modulePath), [
		"lib",
	]);
});

test("package resolution still honors an explicitly mounted hidden path", t => {
	const { root, modulePath, file } = fixture(t);
	file("lib/default.project.json", JSON.stringify({ name: "lib", tree: { $path: ".cache/place/clean.project.json" } }));
	assert.deepEqual(RojoResolver.syntheticPackage(root).getRbxPathFromFilePath(modulePath), [
		"lib",
		"ReplicatedStorage",
		"lib",
		"out",
	]);
});
