declare module 'jpeg-js' {
  export interface RawImageData {
    data: Uint8Array | Buffer;
    width: number;
    height: number;
  }
  export interface EncodedImage {
    data: Buffer;
    width: number;
    height: number;
  }
  export function encode(imgData: RawImageData, quality?: number): EncodedImage;
  export function decode(jpegData: Uint8Array | Buffer): RawImageData;
  const jpeg: {
    encode: typeof encode;
    decode: typeof decode;
  };
  export default jpeg;
}
