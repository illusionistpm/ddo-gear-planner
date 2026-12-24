/**
 * The files a drop carries, with any dropped folder's files read out of it, recursively,
 * so that dropping Trove's folder works as choosing it does. Browsers without the entries
 * API (and jsdom) give the dropped files alone.
 */
export async function droppedFiles(transfer: DataTransfer | null | undefined): Promise<File[]> {
  if (!transfer) {
    return [];
  }
  const entries = Array.from(transfer.items ?? [])
    .map(item => typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null)
    .filter((entry): entry is FileSystemEntry => !!entry);
  if (!entries.length) {
    return Array.from(transfer.files ?? []);
  }
  const files: File[] = [];
  for (const entry of entries) {
    files.push(...await entryFiles(entry));
  }
  return files;
}

async function entryFiles(entry: FileSystemEntry): Promise<File[]> {
  if (entry.isFile) {
    return [await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject))];
  }
  if (!entry.isDirectory) {
    return [];
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const files: File[] = [];
  // readEntries hands a directory over in batches, ending with an empty one.
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (!batch.length) {
      return files;
    }
    for (const child of batch) {
      files.push(...await entryFiles(child));
    }
  }
}
