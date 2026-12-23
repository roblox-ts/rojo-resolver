import path from "path";

import { compileGlob } from "./glob";

export interface SyncRule {
	pattern: string;
	exclude?: string;
	use: string;
	suffix?: string;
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
