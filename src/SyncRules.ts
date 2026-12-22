import path from "path";
import picomatch from "picomatch";

export interface SyncRule {
	pattern: string;
	exclude?: string;
	use: string;
	suffix?: string;
}

// Rojo uses globset's default mode, where a single star can cross directory boundaries.
function compileGlob(pattern: string) {
	// An empty glob cannot match a file. Picomatch rejects it at construction.
	if (!pattern) return () => false;
	return picomatch(pattern, {
		bash: true,
		dot: true,
		fastpaths: false,
		noext: true,
		nonegate: true,
		windows: false,
	});
}

const INIT_FILE = /^init(?:\.(?:server|client|plugin))?\.luau?$|^init\.csv$/;

export function compileRules(base: string, rules: Array<SyncRule>, emitLegacyScripts = true) {
	const compiled = rules.map(rule => ({
		rule,
		include: compileGlob(rule.pattern),
		exclude: rule.exclude ? compileGlob(rule.exclude) : undefined,
	}));

	return (filePath: string) => {
		// Rojo resolves these files when it visits their parent directory, before custom rules.
		const fileName = path.basename(filePath);
		if (INIT_FILE.test(fileName)) return;
		const relative = path.relative(base, filePath);
		if (relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative)) return;

		const normalized = relative.split(path.sep).join("/");
		for (const { rule, include, exclude } of compiled) {
			if (include(normalized) && !exclude?.(normalized)) {
				const suffix = rule.suffix ?? path.extname(fileName);
				const name = suffix && fileName.endsWith(suffix) ? fileName.slice(0, -suffix.length) : fileName;
				const use = rule.use === "clientScript" && !emitLegacyScripts ? "runContextClientScript" : rule.use;
				return { name, use };
			}
		}
	};
}

export type RuleMatcher = ReturnType<typeof compileRules>;
