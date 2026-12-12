import type { SymbolKind } from "@reposentinel/shared";
import type Parser from "web-tree-sitter";
import type { ExtractedImportDraft, ExtractedSymbolDraft } from "../types.js";
import {
  buildSymbolIdentityHash,
  extractHeaderSignature,
  getNodeLocation,
  toCompactSignature,
} from "./shared-helpers.js";

interface PythonScope {
  parentTempId: string | null;
  parentSymbolName: string | null;
  qualifiedPrefix: string | null;
  inClass: boolean;
  isTopLevel: boolean;
}

const ROOT_SCOPE: PythonScope = {
  parentTempId: null,
  parentSymbolName: null,
  qualifiedPrefix: null,
  inClass: false,
  isTopLevel: true,
};

export function extractPythonFromTree(
  rootNode: Parser.SyntaxNode,
  relativePath: string,
): { symbols: ExtractedSymbolDraft[]; imports: ExtractedImportDraft[] } {
  const symbols: ExtractedSymbolDraft[] = [];
  const imports: ExtractedImportDraft[] = [];
  const occurrenceCounter = new Map<string, number>();

  function addSymbol(params: {
    name: string;
    kind: SymbolKind;
    node: Parser.SyntaxNode;
    scope: PythonScope;
    signature: string | null;
  }): ExtractedSymbolDraft {
    const location = getNodeLocation(params.node);
    const qualifiedName = params.scope.qualifiedPrefix
      ? `${params.scope.qualifiedPrefix}.${params.name}`
      : params.name;

    const dedupKey = `${params.kind}|${qualifiedName}|${location.startLine}:${location.startColumn}`;
    const occurrence = (occurrenceCounter.get(dedupKey) ?? 0) + 1;
    occurrenceCounter.set(dedupKey, occurrence);

    const identityHash = buildSymbolIdentityHash({
      relativePath,
      kind: params.kind,
      qualifiedName,
      startLine: location.startLine,
      startColumn: location.startColumn,
      occurrence,
    });

    const exported = params.scope.isTopLevel && !params.name.startsWith("_");

    const draft: ExtractedSymbolDraft = {
      tempId: `sym_${symbols.length + 1}`,
      parentTempId: params.scope.parentTempId,
      parentSymbolName: params.scope.parentSymbolName,
      name: params.name,
      kind: params.kind,
      language: "Python",
      relativePath,
      qualifiedName,
      startLine: location.startLine,
      startColumn: location.startColumn,
      endLine: location.endLine,
      endColumn: location.endColumn,
      exported,
      isDefaultExport: false,
      signature: params.signature,
      identityHash,
    };

    symbols.push(draft);
    return draft;
  }

  function extractPythonImportStatement(node: Parser.SyntaxNode): void {
    const location = getNodeLocation(node);
    for (const child of node.namedChildren) {
      let moduleName: string | null = null;
      const importedNames: string[] = [];

      if (child.type === "dotted_name") {
        moduleName = child.text;
      } else if (child.type === "aliased_import") {
        const nameNode = child.childForFieldName("name");
        const aliasNode = child.childForFieldName("alias");
        if (nameNode) {
          moduleName = nameNode.text;
          if (aliasNode) importedNames.push(`as ${aliasNode.text}`);
        }
      }

      if (!moduleName) continue;

      imports.push({
        sourcePath: relativePath,
        rawSpecifier: moduleName,
        importedNames,
        dependencyType: "PYTHON_IMPORT",
        startLine: location.startLine,
        startColumn: location.startColumn,
        isSupportedPattern: true,
        pythonLeadingDots: 0,
        pythonModuleName: moduleName,
      });

      addSymbol({
        name: moduleName,
        kind: "IMPORT",
        node,
        scope: ROOT_SCOPE,
        signature: toCompactSignature(node.text),
      });
    }
  }

  function extractPythonFromImportStatement(node: Parser.SyntaxNode): void {
    const location = getNodeLocation(node);
    const moduleNode = node.childForFieldName("module_name");
    let leadingDots = 0;
    let moduleName = "";

    if (moduleNode) {
      if (moduleNode.type === "relative_import") {
        const prefixNode = moduleNode.namedChildren.find((c) => c.type === "import_prefix");
        const dottedNode = moduleNode.namedChildren.find((c) => c.type === "dotted_name");
        leadingDots = prefixNode ? prefixNode.text.trim().length : 1;
        moduleName = dottedNode ? dottedNode.text : "";
      } else {
        moduleName = moduleNode.text;
      }
    }

    const importedNames: string[] = [];
    for (const child of node.namedChildren) {
      if (child === moduleNode) continue;
      if (child.type === "dotted_name") {
        importedNames.push(child.text);
      } else if (child.type === "aliased_import") {
        const nameNode = child.childForFieldName("name");
        const aliasNode = child.childForFieldName("alias");
        if (nameNode) {
          importedNames.push(aliasNode ? `${nameNode.text} as ${aliasNode.text}` : nameNode.text);
        }
      } else if (child.type === "wildcard_import") {
        importedNames.push("*");
      }
    }

    const rawSpecifier = `${".".repeat(leadingDots)}${moduleName}`;
    imports.push({
      sourcePath: relativePath,
      rawSpecifier: rawSpecifier || ".",
      importedNames,
      dependencyType: "PYTHON_FROM_IMPORT",
      startLine: location.startLine,
      startColumn: location.startColumn,
      isSupportedPattern: true,
      pythonLeadingDots: leadingDots,
      pythonModuleName: moduleName,
    });

    addSymbol({
      name: rawSpecifier || ".",
      kind: "IMPORT",
      node,
      scope: ROOT_SCOPE,
      signature: toCompactSignature(node.text),
    });
  }

  function visitNode(node: Parser.SyntaxNode, scope: PythonScope): void {
    if (node.type === "ERROR" || node.isMissing) return;

    if (node.type === "import_statement") {
      extractPythonImportStatement(node);
      return;
    }

    if (node.type === "import_from_statement") {
      extractPythonFromImportStatement(node);
      return;
    }

    if (node.type === "decorated_definition") {
      const definition = node.childForFieldName("definition");
      if (definition) {
        visitNode(definition, scope);
      }
      return;
    }

    if (node.type === "function_definition") {
      const nameNode = node.childForFieldName("name");
      const fnName = nameNode?.text ?? "anonymous";
      const kind: SymbolKind = scope.inClass
        ? fnName === "__init__"
          ? "CONSTRUCTOR"
          : "METHOD"
        : "FUNCTION";

      const sym = addSymbol({
        name: fnName,
        kind,
        node,
        scope,
        signature: extractHeaderSignature(node),
      });

      const body = node.childForFieldName("body");
      if (body) {
        visitBlock(body, {
          parentTempId: sym.tempId,
          parentSymbolName: sym.name,
          qualifiedPrefix: sym.qualifiedName,
          inClass: false,
          isTopLevel: false,
        });
      }
      return;
    }

    if (node.type === "class_definition") {
      const nameNode = node.childForFieldName("name");
      const className = nameNode?.text ?? "AnonymousClass";
      const sym = addSymbol({
        name: className,
        kind: "CLASS",
        node,
        scope,
        signature: extractHeaderSignature(node),
      });

      const body = node.childForFieldName("body");
      if (body) {
        visitBlock(body, {
          parentTempId: sym.tempId,
          parentSymbolName: sym.name,
          qualifiedPrefix: sym.qualifiedName,
          inClass: true,
          isTopLevel: false,
        });
      }
      return;
    }

    if (scope.isTopLevel && node.type === "expression_statement") {
      const assignment = node.namedChildren.find((c) => c.type === "assignment");
      if (assignment) {
        const left = assignment.childForFieldName("left");
        if (left && left.type === "identifier") {
          addSymbol({
            name: left.text,
            kind: "VARIABLE",
            node: assignment,
            scope,
            signature: toCompactSignature(assignment.text),
          });
        }
      }
      return;
    }

    if (
      node.type === "if_statement" ||
      node.type === "elif_clause" ||
      node.type === "else_clause" ||
      node.type === "try_statement" ||
      node.type === "except_clause" ||
      node.type === "finally_clause" ||
      node.type === "with_statement" ||
      node.type === "for_statement" ||
      node.type === "while_statement" ||
      node.type === "block"
    ) {
      visitBlock(node, scope);
    }
  }

  function visitBlock(containerNode: Parser.SyntaxNode, scope: PythonScope): void {
    for (const child of containerNode.namedChildren) {
      visitNode(child, scope);
    }
  }

  visitBlock(rootNode, ROOT_SCOPE);

  return { symbols, imports };
}
