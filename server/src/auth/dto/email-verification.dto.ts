import { IsString, MinLength } from 'class-validator';

export class EmailVerificationDto {
  @IsString()
  @MinLength(32)
  token!: string;
}
