import recipes from '@/lib/catalog.json'
import { Gallery } from './gallery'

export default function Cookbook() {
  return (
    <Gallery
      entries={recipes.map(({ id, name, tag }) => ({ id, name, tags: [tag] }))}
    />
  )
}
