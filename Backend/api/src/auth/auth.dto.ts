import { ApiProperty } from '@nestjs/swagger'
import { IsEmail, IsIn, IsString, Length, MaxLength, MinLength } from 'class-validator'

export class RegisterDto {
  @ApiProperty() @IsEmail() @MaxLength(200) email: string
  @ApiProperty({ minLength: 8 }) @IsString() @MinLength(8) @MaxLength(200) password: string
  /** Public registration never allows ADMIN. */
  @ApiProperty({ enum: ['patient', 'nurse'] }) @IsIn(['patient', 'nurse']) role: 'patient' | 'nurse'
  @ApiProperty() @IsString() @Length(2, 120) full_name: string
  @ApiProperty() @IsString() @Length(4, 30) phone: string
}

export class LoginDto {
  @ApiProperty() @IsEmail() email: string
  @ApiProperty() @IsString() @MaxLength(200) password: string
}

export class RefreshDto {
  @ApiProperty() @IsString() @Length(20, 200) refresh_token: string
}

export class ChangePasswordDto {
  @ApiProperty() @IsString() current_password: string
  @ApiProperty({ minLength: 8 }) @IsString() @MinLength(8) @MaxLength(200) new_password: string
}

export class ForgotPasswordDto {
  @ApiProperty() @IsEmail() email: string
}

export class ResetPasswordDto {
  @ApiProperty() @IsString() @Length(20, 200) token: string
  @ApiProperty({ minLength: 8 }) @IsString() @MinLength(8) @MaxLength(200) new_password: string
}
