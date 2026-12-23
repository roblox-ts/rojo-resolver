import path from "path";

const WINDOWS = path.sep === "\\";

const RECURSIVE_PREFIX = "(?:/?|.*/)";
const RECURSIVE_MIDDLE = "(?:/|/.*/)";
const RECURSIVE_SUFFIX = "/.*";

const isSeparator = (char: string) => char === "/" || (WINDOWS && char === "\\");
const escapeRegExp = (text: string) => text.replace(/[\\^$.*+?()[\]{}|-]/g, "\\$&");

// globset matches bytes, so `?` does not match a character that takes several bytes in UTF-8
const toBytes = (text: string) => Buffer.from(text, "utf8").toString("latin1");

/**
 * Compiles a glob the way Rojo does, using the default syntax of Rust's globset crate:
 * `?`, `*`, `**`, `[ab]`, `[!ab]`, `{a,b}` and, except on Windows, `\` escapes. Wildcards can match `/`.
 * Throws if Rojo would reject the pattern.
 */
export function compileGlob(pattern: string) {
	const glob = toBytes(pattern);
	let index = 0;

	const fail = (reason: string) => new Error(`Invalid glob "${pattern}": ${reason}`);

	function parseClass() {
		const negated = glob[index] === "!" || glob[index] === "^";
		if (negated) index++;

		const start = index;
		const ranges = new Array<[string, string]>();
		let inRange = false;
		while (index < glob.length) {
			const first = index === start;
			const char = glob[index++];
			if (char === "]" && !first) {
				if (inRange) ranges.push(["-", "-"]);
				const body = ranges.map(([from, to]) =>
					from === to ? escapeRegExp(from) : `${escapeRegExp(from)}-${escapeRegExp(to)}`,
				);
				return `[${negated ? "^" : ""}${body.join("")}]`;
			}
			if (char === "-" && !first && !inRange) {
				inRange = true;
			} else if (inRange) {
				// as in globset, `a-c-e` widens the previous range to `a-e`
				const range = ranges[ranges.length - 1];
				if (char < range[0]) throw fail("invalid range");
				range[1] = char;
				inRange = false;
			} else {
				ranges.push([char, char]);
			}
		}
		throw fail("unclosed character class");
	}

	function parseAlternates() {
		const branches = new Array<string>();
		while (index < glob.length) {
			const branch = parseTokens(true).join("");
			// globset ignores empty alternatives
			if (branch) branches.push(branch);
			if (glob[index++] === "}") {
				return branches.length > 0 ? `(?:${branches.join("|")})` : "";
			}
		}
		throw fail("unclosed alternate group");
	}

	function parseTokens(nested: boolean) {
		const tokens = new Array<string>();
		const isBranchEnd = () => nested && (glob[index] === "," || glob[index] === "}");

		while (index < glob.length && !isBranchEnd()) {
			const previous = glob[index - 1];
			const char = glob[index++];
			if (char === "?") {
				tokens.push(".");
			} else if (char === "[") {
				tokens.push(parseClass());
			} else if (char === "{") {
				tokens.push(parseAlternates());
			} else if (char === "}") {
				throw fail("unopened alternate group");
			} else if (char === "\\") {
				if (!WINDOWS && index === glob.length) throw fail("dangling escape");
				tokens.push(WINDOWS ? "/" : escapeRegExp(glob[index++]));
			} else if (char !== "*") {
				tokens.push(escapeRegExp(char));
			} else if (glob[index] !== "*") {
				tokens.push(".*");
			} else {
				index++;
				const isEnd = index === glob.length;
				const beforeSeparator = !isEnd && isSeparator(glob[index]);
				if (tokens.length === 0 && (isEnd || beforeSeparator)) {
					tokens.push(RECURSIVE_PREFIX);
					index++;
				} else if (
					tokens.length > 0 &&
					// globset also treats an escaped `,` or `{` inside braces like a separator here
					(isSeparator(previous) || (nested && (previous === "," || previous === "{"))) &&
					(isEnd || beforeSeparator || isBranchEnd())
				) {
					// `**` absorbs the separators around it
					const absorbed = tokens.pop();
					if (absorbed === RECURSIVE_PREFIX) {
						tokens.push(RECURSIVE_PREFIX);
					} else {
						tokens.push(beforeSeparator ? RECURSIVE_MIDDLE : RECURSIVE_SUFFIX);
					}
					if (beforeSeparator) index++;
				} else {
					tokens.push(".*");
				}
			}
		}
		return tokens;
	}

	const tokens = parseTokens(false);
	const source = tokens.length === 1 && tokens[0] === RECURSIVE_PREFIX ? ".*" : tokens.join("");
	const regex = new RegExp(`^${source}$`, "s");
	return (filePath: string) => regex.test(toBytes(filePath));
}
