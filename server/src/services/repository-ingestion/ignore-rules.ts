import path from "node:path";

export const IGNORED_DIRECTORY_NAMES = new Set([
  ".git",
  ".hg",
  ".svn",
  "node_modules",
  "dist",
  "build",
  "out",
  "coverage",
  ".next",
  ".nuxt",
  ".turbo",
  ".cache",
  "vendor",
  "__pycache__",
  ".venv",
  "venv",
  ".pytest_cache",
  ".mypy_cache",
  "target",
  ".idea",
  ".vscode",
  ".gradle",
  ".mvn",
  "bin",
  "obj",
]);

export const IGNORED_EXACT_FILENAMES = new Set([
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lockb",
  "cargo.lock",
  "composer.lock",
  "gemfile.lock",
  "poetry.lock",
  "pipfile.lock",
  ".ds_store",
  "thumbs.db",
]);

export const IGNORED_BINARY_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".ico",
  ".bmp",
  ".tiff",
  ".psd",
  ".pdf",
  ".zip",
  ".tar",
  ".gz",
  ".bz2",
  ".xz",
  ".7z",
  ".rar",
  ".exe",
  ".dll",
  ".so",
  ".dylib",
  ".bin",
  ".class",
  ".jar",
  ".war",
  ".ear",
  ".pyc",
  ".pyo",
  ".o",
  ".a",
  ".lib",
  ".wasm",
  ".woff",
  ".woff2",
  ".ttf",
  ".eot",
  ".otf",
  ".mp3",
  ".mp4",
  ".mov",
  ".avi",
  ".webm",
  ".wav",
  ".sqlite",
  ".db",
  ".lock",
]);

export const LANGUAGE_BY_EXTENSION: Readonly<Record<string, string>> = {
  ".js": "JavaScript",
  ".jsx": "JavaScript",
  ".mjs": "JavaScript",
  ".cjs": "JavaScript",
  ".ts": "TypeScript",
  ".tsx": "TypeScript",
  ".mts": "TypeScript",
  ".cts": "TypeScript",
  ".py": "Python",
  ".pyi": "Python",
  ".java": "Java",
  ".c": "C",
  ".h": "C",
  ".cpp": "C++",
  ".cc": "C++",
  ".cxx": "C++",
  ".hpp": "C++",
  ".hh": "C++",
  ".hxx": "C++",
  ".go": "Go",
  ".rs": "Rust",
  ".php": "PHP",
  ".phtml": "PHP",
  ".html": "HTML",
  ".htm": "HTML",
  ".css": "CSS",
  ".scss": "CSS",
  ".sass": "CSS",
  ".less": "CSS",
  ".json": "JSON",
  ".jsonc": "JSON",
  ".md": "Markdown",
  ".mdx": "Markdown",
  ".yml": "YAML",
  ".yaml": "YAML",
};

const GENERATED_SUFFIXES = [
  ".min.js",
  ".min.css",
  ".bundle.js",
  ".chunk.js",
  ".d.ts",
  ".d.mts",
  ".d.cts",
  ".js.map",
  ".css.map",
  ".pb.go",
  "_pb2.py",
  ".generated.ts",
  ".generated.js",
];

export interface FileClassification {
  ignored: boolean;
  ignoreReason?: string;
  extension: string;
  language: string;
  isGenerated: boolean;
  isSupportedSource: boolean;
}

export function isIgnoredDirectoryName(dirName: string): boolean {
  return IGNORED_DIRECTORY_NAMES.has(dirName.toLowerCase());
}

export function isLikelyGeneratedFilename(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return GENERATED_SUFFIXES.some((suffix) => lower.endsWith(suffix));
}

export function classifyFilePath(relativePath: string): FileClassification {
  const posixPath = relativePath.replace(/\\/g, "/");
  const segments = posixPath.split("/");
  const fileName = segments[segments.length - 1] ?? posixPath;
  const lowerFileName = fileName.toLowerCase();
  const extension = path.posix.extname(lowerFileName);

  for (let i = 0; i < segments.length - 1; i++) {
    const segment = segments[i];
    if (segment && isIgnoredDirectoryName(segment)) {
      return {
        ignored: true,
        ignoreReason: "ignored_directory",
        extension,
        language: "Other",
        isGenerated: false,
        isSupportedSource: false,
      };
    }
  }

  if (IGNORED_EXACT_FILENAMES.has(lowerFileName)) {
    return {
      ignored: true,
      ignoreReason: "lockfile_or_os_metadata",
      extension,
      language: "Other",
      isGenerated: true,
      isSupportedSource: false,
    };
  }

  if (IGNORED_BINARY_EXTENSIONS.has(extension)) {
    return {
      ignored: true,
      ignoreReason: "binary_or_artifact",
      extension,
      language: "Binary",
      isGenerated: false,
      isSupportedSource: false,
    };
  }

  const isGenerated = isLikelyGeneratedFilename(fileName);
  if (
    lowerFileName.endsWith(".min.js") ||
    lowerFileName.endsWith(".min.css") ||
    extension === ".map"
  ) {
    return {
      ignored: true,
      ignoreReason: "minified_or_sourcemap",
      extension,
      language: "Generated",
      isGenerated: true,
      isSupportedSource: false,
    };
  }

  const language = LANGUAGE_BY_EXTENSION[extension] ?? "Other";
  const isSupportedSource = language !== "Other";

  return {
    ignored: false,
    extension,
    language,
    isGenerated,
    isSupportedSource,
  };
}
