import { describe, expect, it } from 'vitest';
import {
  toKeyText,
} from '../src/key.js';

describe('toKeyText', () => {
  const self = '@alice';

  it('composes the recipient, key, session namespace and session atSign', () => {
    expect(toKeyText({ key: 'note', sharedWith: '@bob' }, 'wavi', self)).toBe('@bob:note.wavi@alice');
    expect(toKeyText({ key: 'a.b', sharedWith: '@bob' }, 'wavi', self)).toBe('@bob:a.b.wavi@alice');
    expect(toKeyText({ key: 'k', sharedWith: '@bob.smith' }, 'wavi', self)).toBe('@bob.smith:k.wavi@alice');
    expect(toKeyText({ key: 'note', sharedWith: '@Bob.Smith' }, 'wavi', self)).toBe('@Bob.Smith:note.wavi@alice');
  });

  it('notify sends the key in the namespace it gives', () => {
    expect(toKeyText({ key: 'note', namespace: 'other', sharedWith: '@bob' }, 'wavi', self)).toBe('@bob:note.other@alice');
    expect(toKeyText({ key: 'note', namespace: 'a1_b', sharedWith: '@bob' }, 'wavi', self)).toBe('@bob:note.a1_b@alice');
  });

  it('notify accepts a sharedBy equal to the session atSign in any case', () => {
    expect(
      toKeyText({ key: 'k', sharedWith: '@bob', sharedBy: '@ALICE' } as never, 'wavi', self),
    ).toBe('@bob:k.wavi@alice');
  });

  it('adds no namespace, and ignores a given one, when noNamespace is true', () => {
    expect(toKeyText({ key: 'k', sharedWith: '@bob', noNamespace: true }, 'wavi', self)).toBe('@bob:k@alice');
    expect(
      toKeyText({ key: 'k', namespace: 'other', sharedWith: '@bob', noNamespace: true }, 'wavi', self),
    ).toBe('@bob:k@alice');
    expect(
      toKeyText({ key: 'k', namespace: 'a.b', sharedWith: '@bob', noNamespace: true }, 'wavi', self),
    ).toBe('@bob:k@alice');
  });
});
