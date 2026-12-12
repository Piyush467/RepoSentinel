import type { SymbolKind } from "@reposentinel/shared";
import type Parser from "web-tree-sitter";
import type { ExtractedImportDraft, ExtractedSymbolDraft } from "../types.js";
import {
  buildSymbolIdentityHash,
  extractHeaderSignature,
  getNodeLocation,
  stripStringQuotes,
  toCompactSignature,
} from "./shared-helpers.js";

interface ScopeContext {
  parentTempId: string | null;
  parentSymbolName: string | null;
  qualifiedPrefix: string | null;
  isTopLevel: boolean;
}

const ROOT_SCOPE: ScopeContext = {
  parentTempId: null,
  parentSymbolName: null,
  qualifiedPrefix: null,
  isTopLevel: true,
};

export function extractJsTsFromTree(
  rootNode: Parser.SyntaxNode,
  relativePath: string,
  language: string,
): { symbols: ExtractedSymbolDraft[]; imports: ExtractedImportDraft[] } {
  const symbols: ExtractedSymbolDraft[] = [];
  const imports: ExtractedImportDraft[] = [];
  const occurrenceCounter = new Map<string, number>();

  function addSymbol(params: {
    name: string;
    kind: SymbolKind;
    node: Parser.SyntaxNode;
    scope: ScopeContext;
    exported: boolean;
    isDefaultExport?: boolean;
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

    const draft: ExtractedSymbolDraft = {
      tempId: `sym_${symbols.length + 1}`,
      parentTempId: params.scope.parentTempId,
      parentSymbolName: params.scope.parentSymbolName,
      name: params.name,
      kind: params.kind,
      language,
      relativePath,
      qualifiedName,
      startLine: location.startLine,
      startColumn: location.startColumn,
      endLine: location.endLine,
      endColumn: location.endColumn,
      exported: params.exported,
      isDefaultExport: params.isDefaultExport ?? false,
      signature: params.signature,
      identityHash,
    };

    symbols.push(draft);
    return draft;
  }

  function extractImportStatement(node: Parser.SyntaxNode): void {
    const sourceNode = node.childForFieldName("source");
    if (!sourceNode) return;

    const rawSpecifier = stripStringQuotes(sourceNode.text);
    const location = getNodeLocation(node);
    const importedNames: string[] = [];

    const importClause = node.namedChildren.find((child) => child.type === "import_clause");
    if (importClause) {
      for (const clauseChild of importClause.namedChildren) {
        if (clauseChild.type === "identifier") {
          importedNames.push(clauseChild.text);
        } else if (clauseChild.type === "namespace_import") {
          const aliasNode = clauseChild.namedChildren.find((c) => c.type === "identifier");
          importedNames.push(aliasNode ? `* as ${aliasNode.text}` : "*");
        } else if (clauseChild.type === "named_imports") {
          for (const spec of clauseChild.namedChildren) {
            if (spec.type === "import_specifier") {
              const nameNode = spec.childForFieldName("name");
              const aliasNode = spec.childForFieldName("alias");
              if (nameNode) {
                importedNames.push(
                  aliasNode ? `${nameNode.text} as ${aliasNode.text}` : nameNode.text,
                );
              }
            }
          }
        }
      }
    }

    imports.push({
      sourcePath: relativePath,
      rawSpecifier,
      importedNames,
      dependencyType: "STATIC_IMPORT",
      startLine: location.startLine,
      startColumn: location.startColumn,
      isSupportedPattern: true,
    });

    addSymbol({
      name: rawSpecifier,
      kind: "IMPORT",
      node,
      scope: ROOT_SCOPE,
      exported: false,
      signature: toCompactSignature(node.text),
    });
  }

  function extractExportFromClause(node: Parser.SyntaxNode): string[] {
    const names: string[] = [];
    const exportClause = node.namedChildren.find((c) => c.type === "export_clause");
    if (exportClause) {
      for (const spec of exportClause.namedChildren) {
        if (spec.type === "export_specifier") {
          const nameNode = spec.childForFieldName("name");
          const aliasNode = spec.childForFieldName("alias");
          if (nameNode) {
            names.push(aliasNode ? `${nameNode.text} as ${aliasNode.text}` : nameNode.text);
          }
        }
      }
    } else if (node.children.some((c) => c.type === "*")) {
      names.push("*");
    }
    return names;
  }

  function scanExpressionForDynamicImports(node: Parser.SyntaxNode): void {
    if (node.type === "ERROR" || node.isMissing) return;

    if (node.type === "call_expression") {
      const fnNode = node.childForFieldName("function");
      const argsNode = node.childForFieldName("arguments");

      if (fnNode && (fnNode.type === "import" || fnNode.text === "require") && argsNode) {
        const firstArg = argsNode.namedChildren[0];
        const location = getNodeLocation(node);
        const dependencyType = fnNode.type === "import" ? "DYNAMIC_IMPORT" : "STATIC_IMPORT";

        if (
          firstArg &&
          (firstArg.type === "string" ||
            (firstArg.type === "template_string" &&
              !firstArg.namedChildren.some((c) => c.type === "template_substitution")))
        ) {
          imports.push({
            sourcePath: relativePath,
            rawSpecifier: stripStringQuotes(firstArg.text),
            importedNames: [],
            dependencyType,
            startLine: location.startLine,
            startColumn: location.startColumn,
            isSupportedPattern: true,
          });
        } else {
          imports.push({
            sourcePath: relativePath,
            rawSpecifier: firstArg ? toCompactSignature(firstArg.text, 80) : "<dynamic>",
            importedNames: [],
            dependencyType,
            startLine: location.startLine,
            startColumn: location.startColumn,
            isSupportedPattern: false,
          });
        }
      }
    }

    for (const child of node.namedChildren) {
      if (
        child.type !== "function_declaration" &&
        child.type !== "class_declaration" &&
        child.type !== "arrow_function" &&
        child.type !== "function_expression"
      ) {
        scanExpressionForDynamicImports(child);
      }
    }
  }

  function visitClassBody(classBody: Parser.SyntaxNode, classScope: ScopeContext): void {
    for (const member of classBody.namedChildren) {
      if (member.type === "ERROR" || member.isMissing) continue;

      if (member.type === "method_definition" || member.type === "method_signature") {
        const nameNode = member.childForFieldName("name");
        const memberName = nameNode?.text ?? "anonymous";
        const kind: SymbolKind = memberName === "constructor" ? "CONSTRUCTOR" : "METHOD";
        const methodSymbol = addSymbol({
          name: memberName,
          kind,
          node: member,
          scope: classScope,
          exported: false,
          signature: extractHeaderSignature(member),
        });

        const body = member.childForFieldName("body");
        if (body) {
          visitStatements(body, {
            parentTempId: methodSymbol.tempId,
            parentSymbolName: methodSymbol.name,
            qualifiedPrefix: methodSymbol.qualifiedName,
            isTopLevel: false,
          });
        }
      } else if (member.type === "public_field_definition" || member.type === "field_definition") {
        const nameNode = member.childForFieldName("name");
        const valueNode = member.childForFieldName("value");
        if (
          nameNode &&
          valueNode &&
          (valueNode.type === "arrow_function" || valueNode.type === "function_expression")
        ) {
          const methodSymbol = addSymbol({
            name: nameNode.text,
            kind: "METHOD",
            node: member,
            scope: classScope,
            exported: false,
            signature: extractHeaderSignature(valueNode),
          });
          const body = valueNode.childForFieldName("body");
          if (body) {
            visitStatements(body, {
              parentTempId: methodSymbol.tempId,
              parentSymbolName: methodSymbol.name,
              qualifiedPrefix: methodSymbol.qualifiedName,
              isTopLevel: false,
            });
          }
        }
      }
    }
  }

  function visitDeclaration(
    node: Parser.SyntaxNode,
    scope: ScopeContext,
    exported: boolean,
    isDefaultExport: boolean,
  ): void {
    if (node.type === "ERROR" || node.isMissing) return;

    if (
      node.type === "function_declaration" ||
      node.type === "generator_function_declaration" ||
      node.type === "function_signature"
    ) {
      const nameNode = node.childForFieldName("name");
      const name = nameNode?.text ?? (isDefaultExport ? "default" : "anonymous");
      const sym = addSymbol({
        name,
        kind: "FUNCTION",
        node,
        scope,
        exported,
        isDefaultExport,
        signature: extractHeaderSignature(node),
      });

      const body = node.childForFieldName("body");
      if (body) {
        visitStatements(body, {
          parentTempId: sym.tempId,
          parentSymbolName: sym.name,
          qualifiedPrefix: sym.qualifiedName,
          isTopLevel: false,
        });
      }
      return;
    }

    if (node.type === "class_declaration" || node.type === "abstract_class_declaration") {
      const nameNode = node.childForFieldName("name");
      const name = nameNode?.text ?? (isDefaultExport ? "default" : "AnonymousClass");
      const sym = addSymbol({
        name,
        kind: "CLASS",
        node,
        scope,
        exported,
        isDefaultExport,
        signature: extractHeaderSignature(node),
      });

      const body = node.childForFieldName("body");
      if (body) {
        visitClassBody(body, {
          parentTempId: sym.tempId,
          parentSymbolName: sym.name,
          qualifiedPrefix: sym.qualifiedName,
          isTopLevel: false,
        });
      }
      return;
    }

    if (node.type === "interface_declaration") {
      const nameNode = node.childForFieldName("name");
      if (nameNode) {
        addSymbol({
          name: nameNode.text,
          kind: "INTERFACE",
          node,
          scope,
          exported,
          isDefaultExport,
          signature: extractHeaderSignature(node),
        });
      }
      return;
    }

    if (node.type === "type_alias_declaration") {
      const nameNode = node.childForFieldName("name");
      if (nameNode) {
        addSymbol({
          name: nameNode.text,
          kind: "TYPE_ALIAS",
          node,
          scope,
          exported,
          isDefaultExport,
          signature: toCompactSignature(node.text),
        });
      }
      return;
    }

    if (node.type === "enum_declaration") {
      const nameNode = node.childForFieldName("name");
      if (nameNode) {
        addSymbol({
          name: nameNode.text,
          kind: "ENUM",
          node,
          scope,
          exported,
          isDefaultExport,
          signature: extractHeaderSignature(node),
        });
      }
      return;
    }

    if (node.type === "lexical_declaration" || node.type === "variable_declaration") {
      for (const declarator of node.namedChildren) {
        if (declarator.type !== "variable_declarator") continue;
        const nameNode = declarator.childForFieldName("name");
        const valueNode = declarator.childForFieldName("value");
        if (!nameNode) continue;

        if (
          valueNode &&
          (valueNode.type === "arrow_function" || valueNode.type === "function_expression")
        ) {
          const kind: SymbolKind =
            valueNode.type === "arrow_function" ? "ARROW_FUNCTION" : "FUNCTION";
          const fnSym = addSymbol({
            name: nameNode.text,
            kind,
            node: declarator,
            scope,
            exported,
            isDefaultExport,
            signature: toCompactSignature(
              `${nameNode.text} = ${extractHeaderSignature(valueNode)}`,
            ),
          });

          const fnBody = valueNode.childForFieldName("body");
          if (fnBody) {
            visitStatements(fnBody, {
              parentTempId: fnSym.tempId,
              parentSymbolName: fnSym.name,
              qualifiedPrefix: fnSym.qualifiedName,
              isTopLevel: false,
            });
          }
        } else {
          if (scope.isTopLevel || exported) {
            addSymbol({
              name: nameNode.text,
              kind: "VARIABLE",
              node: declarator,
              scope,
              exported,
              isDefaultExport,
              signature: toCompactSignature(node.text),
            });
          }
          if (valueNode) {
            scanExpressionForDynamicImports(valueNode);
          }
        }
      }
      return;
    }

    // Fallback for decorated classes or other wrapper nodes
    if (node.type === "ambient_declaration") {
      for (const child of node.namedChildren) {
        visitDeclaration(child, scope, exported, isDefaultExport);
      }
      return;
    }

    scanExpressionForDynamicImports(node);
  }

  function visitStatement(node: Parser.SyntaxNode, scope: ScopeContext): void {
    if (node.type === "ERROR" || node.isMissing) return;

    if (node.type === "import_statement") {
      extractImportStatement(node);
      return;
    }

    if (node.type === "export_statement") {
      const hasDefault = node.children.some((c) => c.type === "default");
      const sourceNode = node.childForFieldName("source");

      if (sourceNode) {
        const rawSpecifier = stripStringQuotes(sourceNode.text);
        const location = getNodeLocation(node);
        const exportedNames = extractExportFromClause(node);

        imports.push({
          sourcePath: relativePath,
          rawSpecifier,
          importedNames: exportedNames,
          dependencyType: "RE_EXPORT",
          startLine: location.startLine,
          startColumn: location.startColumn,
          isSupportedPattern: true,
        });

        addSymbol({
          name: exportedNames.length > 0 ? exportedNames.join(", ") : rawSpecifier,
          kind: "EXPORT",
          node,
          scope: ROOT_SCOPE,
          exported: true,
          signature: toCompactSignature(node.text),
        });
        return;
      }

      const declaration = node.childForFieldName("declaration");
      if (declaration) {
        visitDeclaration(declaration, scope, true, hasDefault);
        return;
      }

      const valueNode = node.childForFieldName("value");
      if (hasDefault && valueNode) {
        if (valueNode.type === "arrow_function" || valueNode.type === "function_expression") {
          const sym = addSymbol({
            name: "default",
            kind: valueNode.type === "arrow_function" ? "ARROW_FUNCTION" : "FUNCTION",
            node,
            scope,
            exported: true,
            isDefaultExport: true,
            signature: extractHeaderSignature(valueNode),
          });
          const body = valueNode.childForFieldName("body");
          if (body) {
            visitStatements(body, {
              parentTempId: sym.tempId,
              parentSymbolName: sym.name,
              qualifiedPrefix: sym.qualifiedName,
              isTopLevel: false,
            });
          }
          return;
        }

        if (valueNode.type === "class") {
          const nameNode = valueNode.childForFieldName("name");
          const sym = addSymbol({
            name: nameNode?.text ?? "default",
            kind: "CLASS",
            node,
            scope,
            exported: true,
            isDefaultExport: true,
            signature: extractHeaderSignature(valueNode),
          });
          const body = valueNode.childForFieldName("body");
          if (body) {
            visitClassBody(body, {
              parentTempId: sym.tempId,
              parentSymbolName: sym.name,
              qualifiedPrefix: sym.qualifiedName,
              isTopLevel: false,
            });
          }
          return;
        }

        addSymbol({
          name: valueNode.type === "identifier" ? valueNode.text : "default",
          kind: "EXPORT",
          node,
          scope,
          exported: true,
          isDefaultExport: true,
          signature: toCompactSignature(node.text),
        });
        return;
      }

      const exportedNames = extractExportFromClause(node);
      if (exportedNames.length > 0) {
        for (const exportedItem of exportedNames) {
          const localName = exportedItem.split(" as ")[0]?.trim();
          if (localName) {
            for (const existing of symbols) {
              if (!existing.parentTempId && existing.name === localName) {
                existing.exported = true;
              }
            }
          }
        }

        addSymbol({
          name: exportedNames.join(", "),
          kind: "EXPORT",
          node,
          scope,
          exported: true,
          signature: toCompactSignature(node.text),
        });
      }
      return;
    }

    if (
      node.type === "function_declaration" ||
      node.type === "generator_function_declaration" ||
      node.type === "function_signature" ||
      node.type === "class_declaration" ||
      node.type === "abstract_class_declaration" ||
      node.type === "interface_declaration" ||
      node.type === "type_alias_declaration" ||
      node.type === "enum_declaration" ||
      node.type === "lexical_declaration" ||
      node.type === "variable_declaration" ||
      node.type === "ambient_declaration"
    ) {
      visitDeclaration(node, scope, false, false);
      return;
    }

    // Handle control-flow blocks (if/for/try/statement_block) cleanly for nested declarations
    if (
      node.type === "statement_block" ||
      node.type === "if_statement" ||
      node.type === "else_clause" ||
      node.type === "for_statement" ||
      node.type === "for_in_statement" ||
      node.type === "while_statement" ||
      node.type === "try_statement" ||
      node.type === "catch_clause" ||
      node.type === "finally_clause" ||
      node.type === "switch_statement" ||
      node.type === "switch_body" ||
      node.type === "switch_case" ||
      node.type === "switch_default"
    ) {
      visitStatements(node, scope);
      return;
    }

    scanExpressionForDynamicImports(node);
  }

  function visitStatements(containerNode: Parser.SyntaxNode, scope: ScopeContext): void {
    for (const child of containerNode.namedChildren) {
      visitStatement(child, scope);
    }
  }

  visitStatements(rootNode, ROOT_SCOPE);

  return { symbols, imports };
}
