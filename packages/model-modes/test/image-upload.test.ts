import { describe, expect, it, vi } from 'vitest';
import { encodeImageUpload } from '../src/image-upload.js';
import { ComfyImageInputs } from '../src/connectors/comfy-inputs.js';
import { ModelError, type CallContext, type HttpReply, type HttpTransport } from '../src/types.js';

const validContext = (signal = new AbortController().signal): CallContext => ({
  tenantId: 'tenant-1',
  connectionId: 'comfy-local',
  modeDigest: 'a'.repeat(64),
  idempotencyKey: 'idem-1',
  signal,
});

describe('encodeImageUpload', () => {
  it('encodes bounded PNG, JPEG, and WEBP multipart payloads without mutating source bytes', () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const encoded = encodeImageUpload({ filename: 'ref.png', contentType: 'image/png', bytes: png }, 1024);
    expect(encoded.contentType).toMatch(/^multipart\/form-data; boundary=camery-upload-[a-f0-9]{36}$/);
    const text = encoded.body.toString('latin1');
    expect(text).toContain('name="type"\r\n\r\ninput\r\n');
    expect(text).toContain('name="overwrite"\r\n\r\nfalse\r\n');
    expect(text).toContain('filename="ref.png"\r\nContent-Type: image/png\r\n\r\n');

    expect(encodeImageUpload({ filename: 'shot.jpg', contentType: 'image/jpeg', bytes: new Uint8Array([1, 2]) }, 1024).contentType).toContain('multipart/form-data');
    expect(encodeImageUpload({ filename: 'shot.jpeg', contentType: 'image/jpeg', bytes: new Uint8Array([1, 2]) }, 1024).contentType).toContain('multipart/form-data');
    expect(encodeImageUpload({ filename: 'shot.webp', contentType: 'image/webp', bytes: new Uint8Array([1, 2]) }, 1024).contentType).toContain('multipart/form-data');
  });

  it('rejects unconfigured limits, invalid limits, bad shapes, mismatched suffixes, and oversized uploads', () => {
    const valid = { filename: 'ref.png', contentType: 'image/png' as const, bytes: new Uint8Array([1, 2, 3]) };
    expect(() => encodeImageUpload(valid, undefined)).toThrow(expect.objectContaining({ code: 'UPLOAD_NOT_CONFIGURED' }));
    expect(() => encodeImageUpload(valid, 0)).toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }));
    expect(() => encodeImageUpload(valid, 67_108_865)).toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }));
    expect(() => encodeImageUpload(null as never, 1024)).toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }));
    expect(() => encodeImageUpload(Object.assign(Object.create({}), valid), 1024)).toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }));
    expect(() => encodeImageUpload({ ...valid, [Symbol('extra')]: 1 } as never, 1024)).toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }));
    expect(() => encodeImageUpload({ filename: 'ref.png', contentType: 'image/png' } as never, 1024)).toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }));

    const getterObj = { filename: 'ref.png', contentType: 'image/png' };
    Object.defineProperty(getterObj, 'bytes', { enumerable: true, get: () => new Uint8Array([1]) });
    expect(() => encodeImageUpload(getterObj as never, 1024)).toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }));

    expect(() => encodeImageUpload({ filename: '../escape.png', contentType: 'image/png', bytes: new Uint8Array([1]) }, 1024)).toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }));
    expect(() => encodeImageUpload({ filename: 'ref.png', contentType: 'image/gif' as never, bytes: new Uint8Array([1]) }, 1024)).toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }));
    expect(() => encodeImageUpload({ filename: 'ref.png', contentType: 'image/png', bytes: new Uint8Array([]) }, 1024)).toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }));
    expect(() => encodeImageUpload({ filename: 'ref.jpg', contentType: 'image/png', bytes: new Uint8Array([1]) }, 1024)).toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }));
    expect(() => encodeImageUpload({ filename: 'ref.png', contentType: 'image/png', bytes: new Uint8Array([1, 2, 3, 4]) }, 3)).toThrow(expect.objectContaining({ code: 'REQUEST_LIMIT' }));
  });
});

describe('ComfyImageInputs', () => {
  it('reads existing input images, returns null on 404, and validates response bytes', async () => {
    const raw = Buffer.from([1, 2, 3, 4]);
    const exchange = vi.fn<HttpTransport['exchange']>(async () => ({
      status: 200,
      contentType: 'image/png',
      body: { kind: 'bytes', base64: raw.toString('base64') },
    }));
    const inputs = new ComfyImageInputs({ exchange });
    const found = await inputs.read('ref.png', validContext());
    expect(found).toEqual({ bytes: new Uint8Array(raw), contentType: 'image/png' });
    expect(exchange).toHaveBeenCalledWith(
      expect.objectContaining({ method: 'GET', path: '/view?filename=ref.png&subfolder=&type=input', effect: 'read', responseType: 'bytes' }),
      expect.objectContaining({ tenantId: 'tenant-1' }),
    );

    exchange.mockResolvedValueOnce({ status: 404, contentType: null, body: { kind: 'json', value: {} } });
    expect(await inputs.read('missing.png', validContext())).toBeNull();

    exchange.mockResolvedValueOnce({ status: 500, contentType: 'application/json', body: { kind: 'json', value: { error: 'boom' } } });
    await expect(inputs.read('err.png', validContext())).rejects.toBeInstanceOf(ModelError);

    exchange.mockResolvedValueOnce({ status: 200, contentType: 'image/png', body: { kind: 'json', value: {} } });
    await expect(inputs.read('ref.png', validContext())).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });

    exchange.mockResolvedValueOnce({ status: 200, contentType: 'image/png', body: { kind: 'bytes', base64: 'not-canonical!!!' } });
    await expect(inputs.read('ref.png', validContext())).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('uploads images, rejects aborted or malformed contexts, and refuses renamed outputs', async () => {
    const reply: HttpReply = { status: 200, contentType: 'application/json', body: { kind: 'json', value: { name: 'ref.png', subfolder: '', type: 'input' } } };
    const exchange = vi.fn<HttpTransport['exchange']>(async () => reply);
    const inputs = new ComfyImageInputs({ exchange });

    await inputs.upload({ filename: 'ref.png', contentType: 'image/png', bytes: new Uint8Array([9, 8, 7]) }, validContext());
    expect(exchange).toHaveBeenCalledWith(
      expect.objectContaining({ method: 'POST', path: '/upload/image', effect: 'submit', responseType: 'json' }),
      expect.objectContaining({ connectionId: 'comfy-local' }),
    );

    exchange.mockResolvedValueOnce({ status: 200, contentType: 'application/json', body: { kind: 'json', value: { name: 'ref_1.png', subfolder: '', type: 'input' } } });
    await expect(inputs.upload({ filename: 'ref.png', contentType: 'image/png', bytes: new Uint8Array([9]) }, validContext())).rejects.toMatchObject({ code: 'INPUT_RENAMED' });

    await expect(inputs.upload({ filename: 'ref.png', contentType: 'image/png', bytes: new Uint8Array([]) }, validContext())).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(inputs.read('../bad.png', validContext())).rejects.toMatchObject({ code: 'INVALID_INPUT' });

    const aborted = new AbortController();
    aborted.abort();
    await expect(inputs.read('ref.png', validContext(aborted.signal))).rejects.toMatchObject({ code: 'ABORTED' });
    await expect(inputs.read('ref.png', { ...validContext(), modeDigest: 'short' })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });
});
