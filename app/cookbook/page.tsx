import recipes from '@/lib/catalog.json'
import { ingredients } from '@/lib/shopping'
import { Gallery } from './gallery'

// 公开图册内容随构建固定，避免每次访问时解析全部菜谱。
const entries = recipes.map(({ id, name, tag, instructions }) => ({
  id,
  name,
  tags: [tag],
  description: ingredients(instructions)
    .map((item) => item.name)
    .join(' '),
}))

export default function Cookbook() {
  return <Gallery entries={entries} />
}
