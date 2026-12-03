import brandLogo from '../../assets/brand-logo.svg?raw';

export function BrandLockup(): React.JSX.Element {
  return (
    <div className="brand-lockup" aria-label="材料脱敏助手">
      <span className="brand-mark" aria-hidden="true" dangerouslySetInnerHTML={{ __html: brandLogo }} />
      <div><strong>材料脱敏助手</strong><span>案件材料脱敏工作区</span></div>
      <small className="brand-credit">金桥百信（深圳）律师事务所 李金海</small>
    </div>
  );
}
