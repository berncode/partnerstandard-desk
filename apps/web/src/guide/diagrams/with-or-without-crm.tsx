// The two ways a deal lives, drawn for the guide's Deals section (owner, 2026-12-03): without a CRM, every deal starts
// and changes in PartnerStandard Desk; with Twenty or HubSpot, deals start in the CRM and show up in Desk, and Accept on a
// registration creates the deal there. How often the CRM is read is never drawn.
import { GUIDE_DIAGRAMS } from '@partner-desk/copy';
import { ArrowMarker, BOX, HEAD, LINE, T } from './parts';

const L = GUIDE_DIAGRAMS.withOrWithoutCrm.labels;
/** PartnerStandard Desk's own boxes, in the brand's soft color, as the proposal path marks the step that is yours. */
const DESK = 'fill-brand-soft stroke-brand';

export function WithOrWithoutCrm() {
  return (
    <svg viewBox="0 0 380 270" role="img" aria-label={GUIDE_DIAGRAMS.withOrWithoutCrm.alt} className="block h-auto w-full text-ink-2">
      <ArrowMarker id="crm-arrow" />
      <T x={10} y={18} cls={HEAD} start>{L.without}</T>
      <rect className={DESK} x={10} y={28} width={360} height={74} rx={6} />
      <T x={190} y={50} cls={HEAD}>{L.desk}</T>
      <T x={190} y={71}>{L.deskStarts}</T>
      <T x={190} y={90}>{L.deskAll}</T>

      <T x={10} y={136} cls={HEAD} start>{L.with}</T>
      <rect className={BOX} x={10} y={146} width={150} height={114} rx={6} />
      <T x={85} y={168} cls={HEAD}>{L.crm}</T>
      <T x={85} y={190}>{L.crmStarts}</T>
      <T x={85} y={212}>{L.crmFields1}</T>
      <T x={85} y={230}>{L.crmFields2}</T>
      <line className={LINE} x1={162} y1={192} x2={218} y2={192} markerEnd="url(#crm-arrow)" />
      <T x={190} y={184}>{L.deals}</T>
      <line className={LINE} x1={218} y1={214} x2={162} y2={214} markerEnd="url(#crm-arrow)" />
      <T x={190} y={232}>{L.accept}</T>
      <rect className={DESK} x={220} y={146} width={150} height={114} rx={6} />
      <T x={295} y={168} cls={HEAD}>{L.desk}</T>
      <T x={295} y={190}>{L.deskShown}</T>
      <T x={295} y={212}>{L.deskYours1}</T>
      <T x={295} y={230}>{L.deskYours2}</T>
      <T x={295} y={248}>{L.deskYours3}</T>
    </svg>
  );
}
