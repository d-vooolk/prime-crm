import { describe, expect, it } from 'vitest';
import { planMirror } from './mirrorPlan';

describe('planMirror', () => {
  it('шифрует новые и изменённые, удаляет лишние', () => {
    const source = [{ path: 'wiki/a.jpg', mtimeMs: 1000.7 }, { path: 'wiki/b.jpg', mtimeMs: 5000 }, { path: 'new.jpg', mtimeMs: 1 }];
    const copy = [{ path: 'wiki/a.jpg.enc', mtimeMs: 1000 }, { path: 'wiki/b.jpg.enc', mtimeMs: 2000 }, { path: 'old.jpg.enc', mtimeMs: 1 }];
    const plan = planMirror(source, copy);
    expect(plan.encrypt.map(f => f.path)).toEqual(['wiki/b.jpg', 'new.jpg']);
    expect(plan.remove).toEqual(['old.jpg.enc']);
  });

  it('оборванный временный файл убирается', () => {
    expect(planMirror([], [{ path: 'a.jpg.enc.tmp', mtimeMs: 1 }]).remove).toEqual(['a.jpg.enc.tmp']);
  });
});
