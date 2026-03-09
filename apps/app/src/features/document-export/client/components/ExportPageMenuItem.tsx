import type { JSX } from 'react';
import { useCallback } from 'react';
import { useTranslation } from 'next-i18next';
import { DropdownItem } from 'reactstrap';

type Props = {
  pageId: string;
};

export const ExportPageMenuItem = ({ pageId }: Props): JSX.Element => {
  const { t } = useTranslation('');

  const handleClick = useCallback(() => {
    // Trigger browser download via hidden link
    const url = `/api/v3/document-export/${pageId}`;
    const link = document.createElement('a');
    link.href = url;
    link.download = '';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }, [pageId]);

  return (
    <DropdownItem
      onClick={handleClick}
      className="grw-page-control-dropdown-item"
      data-testid="export-page-btn"
    >
      <span className="material-symbols-outlined me-1 grw-page-control-dropdown-icon">
        download
      </span>
      {t('export_page')}
    </DropdownItem>
  );
};
