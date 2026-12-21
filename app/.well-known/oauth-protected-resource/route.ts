import { metadata } from '@/lib/connector/oauth'
export function GET() {
  return Response.json(metadata)
}
