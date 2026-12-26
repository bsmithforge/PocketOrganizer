# Zips made by the tools people use

Each zip but `link.zip` holds the `files` folder of `../samples/messy-generated`, renamed `messy`, as each tool zips it. One of its names has a dash that isn't ASCII, "messy title — CRLF.md". They were made on a Mac on 25 December 2026, and `test/server/zip-tools.test.ts` reads each one.

| Zip | Made with | What it shows |
| --- | --- | --- |
| `finder.zip` | `ditto -c -k --sequesterRsrc --keepParent messy finder.zip`, which is what Finder's Compress does | UTF-8 names that don't say so, sizes after each file, and a `__MACOSX` folder, because one file had extended attributes, as a downloaded file does |
| `info-zip.zip` | `zip -r info-zip.zip messy`, Info-ZIP 3.0, the `zip` of Linux and of macOS | The most common zip |
| `info-zip-stream.zip` | `zip -r - messy \| cat > info-zip-stream.zip` | Sizes after each file, because it was written to a pipe |
| `info-zip64.zip` | `zip -r -fz info-zip64.zip messy` | zip64, as a zip over 4 GB has it |
| `7-zip.zip` | `7z a -tzip 7-zip.zip messy`, p7zip 17.05 | 7-Zip, as on Windows |
| `bsdtar.zip` | `bsdtar -a -cf bsdtar.zip messy`, libarchive 3.7.4 | The `tar` of Windows 10 and later, and of macOS, with sizes after each file |
| `git-archive.zip` | `git archive --format=zip -o git-archive.zip HEAD:test/folders/samples/messy-generated/files` | Made from the repository rather than the folder, so its files have no top folder |
| `7-zip-aes.zip` | `7z a -tzip -psecret -mem=AES256 7-zip-aes.zip messy` | Locked with a password, with AES, which has to be refused with why |
| `info-zip-password.zip` | `zip -r -P secret info-zip-password.zip messy` | Locked the old way, which has to be refused with why |
| `7-zip-bzip2.zip` | `7z a -tzip -mm=BZip2 7-zip-bzip2.zip messy` | Packed with bzip2, which isn't read, and has to be refused with why |
| `link.zip` | `zip -ry link.zip linked`, for a small folder of one note and `cover.jpg`, a link to `/etc/passwd` | A link, which has to be refused |

## What couldn't be made here

- **Windows Explorer**, "Send to > Compressed folder". Windows 10 writes names that aren't ASCII in the computer's old code page, such as CP437 in the United States, without saying so, and later versions may write UTF-8. The test builds such a zip byte by byte, with a CP437 name and no UTF-8 flag. A name in another old code page, such as Japanese Shift JIS, is read as CP437, so its letters come out wrong, but it is still read safely.
- **A zip from Finder with a password.** Finder can't make one, so the locked zips here come from Info-ZIP and 7-Zip.
