import { IsString, Matches } from 'class-validator';

export class MfaTokenDto {
  @IsString()
  @Matches(/^\d{6}$/)
  token!: string;
}
