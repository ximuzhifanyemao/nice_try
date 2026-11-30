// 导入算法通关村内容资产到本项目
//   源：../../408/algo-study（可用环境变量 ALGO_STUDY_DIR 覆盖）
//   目标：src/data/algo/library.json + public/algo/images/*
//
// 用法：node scripts/import-algorithm-content.mjs
// 只读源目录；重复执行会先清空目标图片目录，保证幂等。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const APP_ROOT = path.resolve(__dirname, '..')

const SOURCE_ROOT = process.env.ALGO_STUDY_DIR
  ? path.resolve(process.env.ALGO_STUDY_DIR)
  : path.resolve(APP_ROOT, '../../408/algo-study')

const SOURCE_LIBRARY = path.join(SOURCE_ROOT, 'src', 'data', 'library.json')
const SOURCE_IMAGES = path.join(SOURCE_ROOT, 'public', 'content', 'images')
const DEST_LIBRARY = path.join(APP_ROOT, 'src', 'data', 'algo', 'library.json')
const DEST_IMAGES = path.join(APP_ROOT, 'public', 'algo', 'images')

if (!fs.existsSync(SOURCE_ROOT)) {
  console.error('[algo:import] 源目录不存在:', SOURCE_ROOT)
  console.error('[algo:import] 可通过环境变量 ALGO_STUDY_DIR 指定算法教程源项目路径')
  process.exit(1)
}
if (!fs.existsSync(SOURCE_LIBRARY)) {
  console.error('[algo:import] 缺少源数据文件:', SOURCE_LIBRARY)
  process.exit(1)
}
if (!fs.existsSync(SOURCE_IMAGES) || !fs.statSync(SOURCE_IMAGES).isDirectory()) {
  console.error('[algo:import] 缺少源图片目录:', SOURCE_IMAGES)
  process.exit(1)
}

const imageFiles = fs
  .readdirSync(SOURCE_IMAGES, { withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => entry.name)

/**
 * 清理语雀导出的原始 HTML：
 * 少数文档（如新手指引）的折叠块里同时混用了 HTML 和 Markdown 图片语法，
 * ReactMarkdown 的 raw HTML 分支不会再把 `![alt](src)` 当成图片，
 * 这里统一转成真正的 <img>，交给 MarkdownContent 的统一图片组件处理。
 */
function normalizeRawHtml(content) {
  let converted = 0
  const next = content.replace(
    /<p([^>]*)>!\[([^\]]*)\]\(([^)]+)\)<\/p>/g,
    (_match, attrs, alt, src) => {
      converted += 1
      return `<p${attrs}><img src="${src}" alt="${alt}" loading="lazy"></p>`
    },
  )
  return { content: next, converted }
}

// 清空并重建目标目录，避免上一次导入的旧文件残留
fs.rmSync(DEST_IMAGES, { recursive: true, force: true })
fs.mkdirSync(DEST_IMAGES, { recursive: true })
fs.mkdirSync(path.dirname(DEST_LIBRARY), { recursive: true })

const library = JSON.parse(fs.readFileSync(SOURCE_LIBRARY, 'utf8'))
let normalizedImages = 0
for (const doc of library.docs ?? []) {
  const result = normalizeRawHtml(doc.content ?? '')
  doc.content = result.content
  normalizedImages += result.converted
}

fs.writeFileSync(DEST_LIBRARY, JSON.stringify(library, null, 2), 'utf8')

let imageBytes = 0
for (const name of imageFiles) {
  const source = path.join(SOURCE_IMAGES, name)
  fs.copyFileSync(source, path.join(DEST_IMAGES, name))
  imageBytes += fs.statSync(source).size
}

const copiedImages = fs.readdirSync(DEST_IMAGES, { withFileTypes: true }).filter((entry) => entry.isFile()).length

console.log('[algo:import] 完成')
console.log(`  源目录：${SOURCE_ROOT}`)
console.log(`  文档：${library.docs?.length ?? 0} 篇`)
console.log(`  分组：${library.levels?.length ?? 0} 个`)
console.log(`  图片：${copiedImages} 张（${(imageBytes / 1024 / 1024).toFixed(1)} MB）`)
console.log(`  HTML 内 Markdown 图片转 <img>：${normalizedImages} 处`)
console.log(`  数据：${path.relative(APP_ROOT, DEST_LIBRARY)}`)
console.log(`  图片：${path.relative(APP_ROOT, DEST_IMAGES)}`)
