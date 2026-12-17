import {
  S3Client,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
} from '@aws-sdk/client-s3'
import { Upload } from '@aws-sdk/lib-storage'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

const env = process.env
export const clips = env.CV_CLIP_BUCKET_NAME
export const datasets = env.CV_DATASET_BUCKET_NAME
export const submissions = env.CV_BULK_SUBMISSION_BUCKET_NAME
if (
  !clips ||
  !datasets ||
  !submissions ||
  !env.S3_ENDPOINT ||
  !env.S3_REGION ||
  !env.S3_KEY_ID ||
  !env.S3_SECRET_KEY
)
  throw Error('Incomplete S3 configuration')
if (
  env.NODE_ENV === 'production' &&
  new URL(env.S3_ENDPOINT).protocol !== 'https:'
)
  throw Error('S3 requires HTTPS')
const client = new S3Client({
  endpoint: env.S3_ENDPOINT,
  region: env.S3_REGION,
  forcePathStyle: true,
  credentials: {
    accessKeyId: env.S3_KEY_ID,
    secretAccessKey: env.S3_SECRET_KEY,
  },
  requestChecksumCalculation: 'WHEN_REQUIRED',
  responseChecksumValidation: 'WHEN_REQUIRED',
})

export function upload(Bucket, Key, Body, ContentType) {
  return new Upload({
    client,
    params: { Bucket, Key, Body, ContentType },
    queueSize: 2,
    partSize: 16 * 1024 * 1024,
  }).done()
}
export function read(Bucket, Key) {
  return client.send(new GetObjectCommand({ Bucket, Key }))
}
export function metadata(Bucket, Key) {
  return client.send(new HeadObjectCommand({ Bucket, Key }))
}
export function remove(Bucket, Key) {
  return client.send(new DeleteObjectCommand({ Bucket, Key }))
}
export function signedUrl(Bucket, Key) {
  return getSignedUrl(client, new GetObjectCommand({ Bucket, Key }), {
    expiresIn: 900,
  })
}
