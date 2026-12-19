import { useTranslation } from 'react-i18next';
import { Button } from '../../components';
import { setLanguage } from '../../i18n';

/** Before signing in: switches to the other language, named in that language («English», «Norsk»). */
export function LanguageSwitch() {
  const { i18n } = useTranslation();
  const other = i18n.language === 'en' ? 'nb' : 'en';
  return (
    <Button variant="ghost" size="sm" lang={other} onClick={() => void setLanguage(other)}>
      {other === 'en' ? 'English' : 'Norsk'}
    </Button>
  );
}
