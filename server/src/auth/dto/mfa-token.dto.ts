import { IsString, Matches } from 'class-validator';

export class MfaTokenDto {
  @IsString()
  @Matches(/^(?:\d{6}|\d{8})$/)
  token!: string;
}
