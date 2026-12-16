(function (root) {
  'use strict';

  const GENERIC_EXACT = new Set([
    '', 'photo', 'image', 'picture', 'media', 'video', 'file', 'upload',
    'download', 'untitled', 'untitled media', 'pusoai photo', 'community photo',
    'community upload', 'user upload', 'user-upload', 'new photo', 'new image'
  ]);
  const TITLE_SMALL_WORDS = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'with']);
  const KEEP_UPPERCASE = new Set(['ai', 'gta', 'usa', 'uk', '3d', '4k', '8k', 'vr', 'hd']);

  function cleanText(value) {
    return String(value == null ? '' : value)
      .normalize('NFKC')
      .replace(/[\u00AD\u200B-\u200D\uFEFF]/g, '')
      .replace(/[‐‑‒–—−]/g, '-')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function stripExtension(value) {
    return cleanText(value).replace(/\.[a-z0-9]{2,6}$/i, '');
  }

  function comparable(value) {
    return stripExtension(value).toLowerCase().replace(/[_-]+/g, ' ').replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim();
  }

  function isGenericName(value) {
    const name = comparable(value);
    if (!name || GENERIC_EXACT.has(name)) return true;
    if (/^(?:img|dsc|pxl|vid|mov|screenshot|whatsapp image|image|photo|picture|upload|download|file)(?:\s+\d.*)?$/i.test(name)) return true;
    if (/^\d{5,}$/.test(name)) return true;
    if (/^[a-f0-9]{8}(?:\s+[a-f0-9-]+){0,4}$/i.test(name)) return true;
    return false;
  }

  function candidateText(value, source) {
    let text = cleanText(value);
    if (!text) return '';

    if (source === 'filename') text = stripExtension(text);
    if (source === 'tags') text = text.replace(/[#]/g, ' ').replace(/[,;|]+/g, ' ');
    text = text
      .replace(/\b\d+\s*:\s*\d+\b/g, ' ')
      .replace(/^(?:please\s+)?(?:create|generate|make|design|edit|upload)\s+/i, '')
      .replace(/^(?:an?|the)\s+(?=(?:photo|image|picture|render|illustration)\b)/i, '')
      .replace(/^(?:photo|image|picture|render|illustration)\s+(?:of\s+)?/i, '')
      .replace(/^(?:an?|the)\s+/i, '')
      .replace(/[._]+/g, ' ')
      .replace(/[-]+/g, ' ')
      .replace(/[^\p{L}\p{N}\s']/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    // Prompts are long; keep the most useful opening phrase rather than saving a paragraph as a name.
    const firstSentence = text.split(/[.!?;|]/)[0].trim();
    if (firstSentence) text = firstSentence;

    const words = text.split(' ').filter(Boolean);
    while (words.length && /^(?:a|an|the|please|create|generate|make|design|photo|image|picture|prompt)$/i.test(words[0])) words.shift();
    const filtered = words.filter(word => !/^(?:ultra[- ]?realistic|photorealistic|hyper[- ]?realistic|high[- ]?quality|professional|detailed|resolution)$/i.test(word));
    const chosen = filtered.slice(0, 9);
    if (!chosen.length) return '';

    const titled = chosen.map((word, index) => {
      const lower = word.toLowerCase();
      if (KEEP_UPPERCASE.has(lower)) return lower.toUpperCase();
      if (index > 0 && TITLE_SMALL_WORDS.has(lower)) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    }).join(' ').replace(/\bT Shirt\b/gi, 'T-Shirt').replace(/\s+/g, ' ').trim();

    if (isGenericName(titled)) return '';
    if (titled.length <= 64) return titled;
    return titled.slice(0, 65).replace(/\s+\S*$/, '').replace(/[ ,;:.-]+$/, '').trim();
  }

  function generate(options) {
    const input = options && typeof options === 'object' ? options : {};
    const captionName = candidateText(input.caption, 'caption');
    if (captionName) return captionName;

    const fileName = candidateText(input.fileName, 'filename');
    if (fileName) return fileName;

    const tagName = candidateText(input.tags, 'tags');
    if (tagName) return tagName;

    const category = cleanText(input.category);
    const safeCategory = category && !/^(?:other|general|uncategorized|all)$/i.test(category)
      ? candidateText(category, 'category')
      : '';
    const mediaType = String(input.mediaType || 'image').toLowerCase() === 'video' ? 'Video' : 'Photo';
    return (safeCategory || 'Creative') + ' ' + mediaType;
  }

  root.PusoAIPhotoNameGenerator = Object.freeze({
    generate: generate,
    isGeneric: isGenericName
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
