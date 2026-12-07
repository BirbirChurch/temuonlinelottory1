export interface EthiopianBankDefinition {
  code: string;
  nameAm: string;
  nameEn: string;
  accountHint: string;
}

export const ETHIOPIAN_BANKS: EthiopianBankDefinition[] = [
  { code: 'CBE', nameAm: 'የኢትዮጵያ ንግድ ባንክ (CBE)', nameEn: 'Commercial Bank of Ethiopia', accountHint: '1000...' },
  { code: 'TELEBIRR', nameAm: 'ቴሌብር (Telebirr)', nameEn: 'Telebirr', accountHint: '09...' },
  { code: 'CBE_BIRR', nameAm: 'ሲቢኢ ብር (CBE Birr)', nameEn: 'CBE Birr', accountHint: '09...' },
  { code: 'AWASH', nameAm: 'አዋሽ ባንክ (Awash Bank)', nameEn: 'Awash Bank', accountHint: '013...' },
  { code: 'ABYSSINIA', nameAm: 'አቢሲኒያ ባንክ (Abyssinia)', nameEn: 'Bank of Abyssinia', accountHint: '10...' },
  { code: 'DASHEN', nameAm: 'ዳሸን ባንክ (Dashen Bank)', nameEn: 'Dashen Bank', accountHint: '50...' },
  { code: 'COOP', nameAm: 'ኦሮሚያ ኅብረት ሥራ ባንክ (Coopbank)', nameEn: 'Cooperative Bank of Oromia', accountHint: '10...' },
  { code: 'NIB', nameAm: 'ንብ ኢንተርናሽናል ባንክ (Nib)', nameEn: 'Nib International Bank', accountHint: '70...' },
  { code: 'ZEMEN', nameAm: 'ዘመን ባንክ (Zemen Bank)', nameEn: 'Zemen Bank', accountHint: '10...' },
  { code: 'HIBRET', nameAm: 'ህብረት ባንክ (Hibret Bank)', nameEn: 'Hibret Bank', accountHint: '10...' },
  { code: 'WEGAGEN', nameAm: 'ወጋገን ባንክ (Wegagen)', nameEn: 'Wegagen Bank', accountHint: '00...' },
  { code: 'BUNNA', nameAm: 'ቡና ባንክ (Bunna Bank)', nameEn: 'Bunna Bank', accountHint: '10...' },
  { code: 'BERHAN', nameAm: 'ብርሃን ባንክ (Berhan Bank)', nameEn: 'Berhan Bank', accountHint: '10...' },
  { code: 'ABAY', nameAm: 'አባይ ባንክ (Abay Bank)', nameEn: 'Abay Bank', accountHint: '10...' },
  { code: 'AMHARA', nameAm: 'አማራ ባንክ (Amhara Bank)', nameEn: 'Amhara Bank', accountHint: '99...' },
  { code: 'OROMIA', nameAm: 'ኦሮሚያ ባንክ (Oromia Bank)', nameEn: 'Oromia Bank', accountHint: '10...' },
  { code: 'ENAT', nameAm: 'እናት ባንክ (Enat Bank)', nameEn: 'Enat Bank', accountHint: '00...' },
  { code: 'SIINQEE', nameAm: 'ሲንቄ ባንክ (Siinqee Bank)', nameEn: 'Siinqee Bank', accountHint: '10...' },
  { code: 'LION', nameAm: 'አንበሳ ባንክ (Lion Bank)', nameEn: 'Lion International Bank', accountHint: '00...' },
  { code: 'MPESA', nameAm: 'ኤም-ፔሳ (M-Pesa)', nameEn: 'M-Pesa Safaricom Ethiopia', accountHint: '07...' },
  { code: 'TSEHAY', nameAm: 'ፀሐይ ባንክ (Tsehay Bank)', nameEn: 'Tsehay Bank', accountHint: '10...' },
  { code: 'HIJRA', nameAm: 'ሂጅራ ባንክ (Hijra Bank)', nameEn: 'Hijra Bank', accountHint: '10...' },
  { code: 'ZAMZAM', nameAm: 'ዘምዘም ባንክ (ZamZam Bank)', nameEn: 'ZamZam Bank', accountHint: '10...' },
  { code: 'GOH', nameAm: 'ጎህ ቤቶች ባንክ (Goh Betoch)', nameEn: 'Goh Betoch Bank', accountHint: '10...' },
  { code: 'OTHER', nameAm: 'ሌላ ባንክ', nameEn: 'Other Bank', accountHint: 'የሂሳብ ቁጥር' },
];

export function getBankByCode(code: string): EthiopianBankDefinition {
  return (
    ETHIOPIAN_BANKS.find((b) => b.code === code) ?? {
      code: 'OTHER',
      nameAm: code,
      nameEn: code,
      accountHint: 'የሂሳብ ቁጥር',
    }
  );
}
