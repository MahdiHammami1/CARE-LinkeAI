import 'dotenv/config'
import { plainToInstance, Transform } from 'class-transformer'
import { IsIn, IsInt, IsNumber, IsString, IsUrl, Max, Min, MinLength, validateSync } from 'class-validator'

const bool = ({ value }: { value: unknown }) => value === true || value === 'true'

export class Env {
  @IsIn(['development', 'production', 'test']) NODE_ENV = 'development'
  @Transform(({ value }) => Number(value)) @IsInt() PORT = 3001

  @IsString() @MinLength(10) MONGODB_URI: string
  @IsString() MONGODB_DATABASE = 'carelink_ai'

  @IsIn(['jwt']) AUTH_PROVIDER = 'jwt'
  @IsString() @MinLength(32) JWT_ACCESS_SECRET: string
  @IsString() @MinLength(32) JWT_REFRESH_SECRET: string
  @IsString() JWT_ACCESS_EXPIRATION = '15m'
  @IsString() JWT_REFRESH_EXPIRATION = '7d'

  @IsUrl({ require_tld: false }) FRONTEND_URL = 'http://localhost:5173'

  @IsUrl({ require_tld: false }) AI_SERVICE_URL = 'http://localhost:8000'
  @Transform(({ value }) => Number(value)) @IsInt() @Min(1000) AI_TIMEOUT_MS = 30000
  @Transform(bool) AI_DEMO_MODE = false
  @Transform(({ value }) => Number(value)) @IsNumber() @Min(0) @Max(1) SIGN_LANGUAGE_CONFIDENCE_THRESHOLD = 0.8

  @Transform(({ value }) => Number(value)) @IsInt() @Min(1) @Max(50) UPLOAD_MAX_SIZE_MB = 10
  @IsIn(['local']) STORAGE_PROVIDER = 'local'
  @IsString() @MinLength(32) STORAGE_SIGNING_SECRET: string

  @IsIn(['simulation']) PAYMENT_MODE = 'simulation'
  @Transform(bool) DEMO_MODE = false
  @IsString() DEMO_PASSWORD = ''
}

let cached: Env | null = null

/** Validated environment. Throws at startup with the names (never the values) of invalid variables. */
export function env(): Env {
  if (cached) return cached
  const e = plainToInstance(Env, { ...new Env(), ...process.env }, { enableImplicitConversion: false })
  const errors = validateSync(e, { skipMissingProperties: false })
  if (errors.length) throw new Error(`Invalid environment variables: ${errors.map((x) => x.property).join(', ')}`)
  cached = e
  return e
}
