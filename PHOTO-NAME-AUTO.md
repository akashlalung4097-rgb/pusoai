# PusoAI automatic photo names

The admin photo uploader now fills the Photo name field automatically when it is blank or contains a generic placeholder.

## Naming order

1. Caption: use the descriptive beginning of the caption.
2. Original filename: use a meaningful uploaded filename.
3. Tags: use descriptive tags or hashtags.
4. Category: use a safe fallback such as \`Nature Photo\` or \`Creative Video\`.

The generated name is kept short and readable. A name typed manually by the admin is preserved. If a generated name is active, changing the caption, tags, or category refreshes the suggestion before saving.

## Safety

- This changes only the \`photos.name\` value saved for that media record.
- It does not rename, move, delete, or re-upload any Supabase Storage object.
- Existing descriptive names are left unchanged.
- Existing generic names are regenerated when that photo is edited and saved.
- Gallery SEO sync uses the saved photo name when creating metadata and titles.

## Test

Run:

\`\`\`bash
node scripts/test_photo_name_generator.js
node --check photo-name-generator.js
node --check app.js
\`\`\`
