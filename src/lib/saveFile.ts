import { IS_NATIVE } from "./native";

/**
 * Saving a file the person made (a recording). On the website the browser
 * downloads it. Inside the Android app that trick does nothing, so the file
 * is written straight into the phone's Documents folder, under
 * "Soundtrack to the World"; if the phone won't allow that, the share sheet
 * opens instead so it can be saved to Files, Drive, etc.
 *
 * Returns a short line to show the person, or null.
 */
const FOLDER = "Soundtrack to the World";
const CHUNK = 3 * 1024 * 1024; // written in pieces, so long recordings don't run the phone out of memory

function webDownload(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function toBase64(part: Blob) {
  const bytes = new Uint8Array(await part.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

async function writeInChunks(blob: Blob, path: string, directory: string) {
  const { Filesystem } = await import("@capacitor/filesystem");
  for (let at = 0; at < blob.size || at === 0; at += CHUNK) {
    const data = await toBase64(blob.slice(at, at + CHUNK));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const opts = { path, data, directory: directory as any, recursive: true };
    if (at === 0) await Filesystem.writeFile(opts);
    else await Filesystem.appendFile(opts);
    if (blob.size === 0) break;
  }
  return Filesystem;
}

export async function saveFile(blob: Blob, name: string): Promise<string | null> {
  if (!IS_NATIVE) {
    webDownload(blob, name);
    return null;
  }
  const { Directory } = await import("@capacitor/filesystem");
  try {
    const { Filesystem } = await import("@capacitor/filesystem");
    // Only older phones (Android 9 and before) ask for this
    await Filesystem.requestPermissions().catch(() => {});
    await writeInChunks(blob, `${FOLDER}/${name}`, Directory.Documents);
    return `Saved to Documents › ${FOLDER}`;
  } catch {
    // Couldn't write to Documents: hand it to the share sheet instead
    try {
      const fs = await writeInChunks(blob, name, Directory.Cache);
      const { uri } = await fs.getUri({ path: name, directory: Directory.Cache });
      const { Share } = await import("@capacitor/share");
      await Share.share({ title: name, files: [uri] });
      return null;
    } catch {
      return "Couldn't save the recording on this phone";
    }
  }
}
