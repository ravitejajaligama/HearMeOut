/**
 * Mock nanoid for Jest compatibility
 * Uses crypto.randomBytes for secure ID generation
 */

const crypto = require('crypto');

function customAlphabet(alphabet, size) {
  return function custom() {
    const bytes = crypto.randomBytes(size);
    let result = '';
    for (let i = 0; i < size; i++) {
      result += alphabet[bytes[i] % alphabet.length];
    }
    return result;
  };
}

module.exports = { customAlphabet };

