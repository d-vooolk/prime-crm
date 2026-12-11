import { describe, expect, it } from 'vitest';
import { parseSse } from './sse';

describe('parseSse', () => {
  it('события, пинги и служебные строки', () => {
    const { data, rest } = parseSse('retry: 3000\n\n: ping\n\ndata: {"a":1}\n\ndata: {"b":2}\n\n');
    expect(data).toEqual(['{"a":1}', '{"b":2}']);
    expect(rest).toBe('');
  });

  it('событие, разрезанное между кусками, собирается со следующим', () => {
    const first = parseSse('data: {"type":"insta');
    expect(first.data).toEqual([]);
    const second = parseSse(`${first.rest}gram"}\n\n`);
    expect(second.data).toEqual(['{"type":"instagram"}']);
  });

  it('переводы строк \\r\\n', () => {
    expect(parseSse('data: x\r\n\r\n').data).toEqual(['x']);
  });
});
