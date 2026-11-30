# Ready-made MIDI from open sources (downloaded by script, licences checked per file)

- mutopia/: Mutopia Project piano pieces whose piece-info licence is Public Domain or CC BY (no share-alike);
  index.tsv lists composer, title, licence (exact wording), piece-info URL and files (.mid plus LilyPond source).
  Fetched with tools/music/mutopia_fetch.mjs. CC BY items need the credit line from their piece-info page.
- commons/: Wikimedia Commons MIDI files licensed Public domain, CC0 or CC BY (no share-alike), at least 8 KB
  (skips tiny theory examples); index.tsv lists licence, author and the Commons page. Fetched with
  tools/music/commons_fetch.py (resumable; still being completed).
These are other people's encodings: quality varies, and some Commons files are synthesised renditions of excerpts.
