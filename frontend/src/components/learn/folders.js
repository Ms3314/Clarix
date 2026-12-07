// The classroom's files by top-level folder (sub-folders included). Folders with no files are left out.
export function groupByFolder(folders, resources) {
  const byId = new Map(folders.map((f) => [f.id, f]))
  const topOf = (folderId) => {
    let folder = byId.get(folderId)
    while (folder && byId.has(folder.parent_id)) folder = byId.get(folder.parent_id)
    return folder
  }
  const files = new Map()
  const loose = []
  for (const r of resources) {
    const top = topOf(r.folder_id)
    if (!top) loose.push(r)
    else files.set(top.id, [...(files.get(top.id) || []), r])
  }
  const grouped = folders
    .filter((f) => files.has(f.id))
    .map((f) => ({ id: f.id, name: f.name, resources: files.get(f.id) }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  return { grouped, loose }
}
