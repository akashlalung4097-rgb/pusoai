'use strict';
const assert = require('node:assert/strict');
require('../photo-name-generator.js');

const generator = globalThis.PusoAIPhotoNameGenerator;
assert.ok(generator && typeof generator.generate === 'function', 'generator should load');
assert.equal(generator.generate({ fileName: 'sunset-mountain-lake.webp' }), 'Sunset Mountain Lake');
assert.equal(
  generator.generate({ caption: 'A peaceful Japanese garden in spring with cherry blossoms.' }),
  'Peaceful Japanese Garden in Spring with Cherry Blossoms'
);
assert.equal(generator.generate({ fileName: 'IMG_20261215_123456.jpg', tags: '#cats #pets' }), 'Cats Pets');
assert.equal(generator.generate({ fileName: 'photo.jpg', category: 'Nature' }), 'Nature Photo');
assert.equal(generator.generate({ category: 'Other', mediaType: 'video' }), 'Creative Video');
assert.equal(generator.isGeneric('Untitled Media'), true);
assert.equal(generator.isGeneric('Sunset Mountain'), false);
console.log('Automatic photo-name generator tests passed.');
