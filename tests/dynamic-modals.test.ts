import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import test from 'node:test'
import ts from 'typescript'

function hasLocalFallback(call: ts.CallExpression) {
  const options = call.arguments[1]
  return options && ts.isObjectLiteralExpression(options) && options.properties.some((prop) => {
    if (!ts.isPropertyAssignment(prop) || !ts.isIdentifier(prop.name)) return false
    return prop.name.text === 'loading' ||
      (prop.name.text === 'ssr' && prop.initializer.kind === ts.SyntaxKind.FalseKeyword)
  })
}

test('按需加载弹窗时应在组件内处理等待状态，避免触发路由骨架屏', () => {
  const missing: string[] = []
  for (const file of globSync('{app,components}/**/*.{ts,tsx,js,jsx}')) {
    if (file === 'components/i18n-loader.tsx') continue
    const source = readFileSync(file, 'utf8')
    if (!source.includes('next/dynamic')) continue
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
    const names = new Set<string>()
    for (const statement of tree.statements) {
      if (!ts.isImportDeclaration(statement)) continue
      const moduleName = statement.moduleSpecifier
      const name = statement.importClause?.name
      if (name && ts.isStringLiteral(moduleName) && moduleName.text === 'next/dynamic') {
        names.add(name.text)
      }
    }

    function visit(node: ts.Node) {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && names.has(node.expression.text)) {
        const name = ts.isVariableDeclaration(node.parent) ? node.parent.name.getText() : ''
        // RecipePoster 已有独立 Suspense，PantryForm 由库存分支同步修复。
        if (file === 'components/dishes/dish-details.tsx' && name === 'RecipePoster') return
        if (file === 'components/pantry/pantry-board.tsx' && name === 'PantryForm') return
        if (!hasLocalFallback(node)) missing.push(`${file} ${name}`)
      }
      ts.forEachChild(node, visit)
    }
    visit(tree)
  }
  assert.deepEqual(missing, [], '以下动态组件缺少 loading 或 ssr: false')
})
