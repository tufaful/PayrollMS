import {buildHrComplianceReportDataset} from './builders/hrComplianceDatasets';
import {buildPayrollReportDataset} from './builders/payrollDatasets';
import type {ReportDatasetContext, ReportTab, ReportTableDataset} from './reportTypes';

export function buildReportDataset(
  tab: ReportTab,
  ctx: ReportDatasetContext
): ReportTableDataset {
  const result =
    buildPayrollReportDataset(tab, ctx) ?? buildHrComplianceReportDataset(tab, ctx);
  if (result) return result;
  return {
    title: '',
    sheetName: 'Report',
    columns: [],
    rows: [],
  };
}
