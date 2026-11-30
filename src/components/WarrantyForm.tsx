import React, { useEffect, useRef, useState } from 'react';
import { User, Package, Calendar, Send, Sparkles, AlertCircle, RotateCcw, Plus, Trash2, FileText, Building2, HelpCircle, CheckCircle2, RefreshCw, CheckSquare, Square, Layers, Layers2, ToggleLeft, ToggleRight, Check, Database } from 'lucide-react';
import { WarrantyFormData, ProductItemRow, ReferenceTypeOption, PoInvoiceTypeOption, NoteOption, ParsedCustomerDetails, ParsedOrder, MultiOrderMode } from '../types';
import { CatalogItem, CatalogMatch } from '../utils/warrantyRules';
import { IndexedCatalogItem, getCachedCatalog, loadCatalogItems, matchOrderItemToCatalog } from '../utils/catalogSearch';
import { CustomerRecord, IndexedCustomerRecord, getCachedCustomers, loadCustomerRecords, refreshCustomerRecords, CustomerRecordItem } from '../utils/customerSearch';
import { ProductDescriptionAutocomplete } from './ProductDescriptionAutocomplete';
import { CustomerAutocomplete } from './CustomerAutocomplete';
import { CustomerDatabaseModal } from './CustomerDatabaseModal';
import { AiCustomerExtractor, AiExtractorResult } from './AiCustomerExtractor';
import { parseCustomerAddress, formatDateForCertificate } from '../utils/templateParser';
import { parseCustomerWithAi, isUnstructuredCustomerRecord } from '../utils/customerExtractor';
import { groupItemsBySeries, deduplicateItems, formatListWithAmpersand } from '../utils/seriesGrouping';

interface WarrantyFormProps {
  formData: WarrantyFormData;
  onChange: (newData: Partial<WarrantyFormData>) => void;
  onSubmit: () => void;
  isGenerating: boolean;
  step: number;
}

export const WarrantyForm: React.FC<WarrantyFormProps> = ({
  formData,
  onChange,
  onSubmit,
  isGenerating,
  step,
}) => {
  const [errors, setErrors] = useState<{
    customerAddress?: string;
    date?: string;
    items?: string;
    referenceName?: string;
    poNumber?: string;
    noteContent?: string;
  }>({});

  const [catalog, setCatalog] = useState<IndexedCatalogItem[]>(() => getCachedCatalog());
  const [customers, setCustomers] = useState<IndexedCustomerRecord[]>(() => getCachedCustomers());
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerRecord | null>(null);
  const [availableOrders, setAvailableOrders] = useState<CustomerRecord[]>([]);
  const [selectedOrderIndex, setSelectedOrderIndex] = useState<number>(0);
  const [activeOrderItems, setActiveOrderItems] = useState<CustomerRecordItem[]>([]);
  const [multiOrderMode, setMultiOrderMode] = useState<MultiOrderMode>(() => formData.multiOrderMode || 'single');
  const [selectedProjectName, setSelectedProjectName] = useState<string>(() => formData.selectedProjectName || '');
  const [checkedOrderIndices, setCheckedOrderIndices] = useState<number[]>([]);
  const [groupBySeries, setGroupBySeries] = useState<boolean>(() => formData.groupBySeries !== false);
  const [hasManuallyEditedReference, setHasManuallyEditedReference] = useState(false);
  const [isAiExtractingDropdown, setIsAiExtractingDropdown] = useState(false);
  const [isAiBoxOpen, setIsAiBoxOpen] = useState(false);
  const [isDbModalOpen, setIsDbModalOpen] = useState(false);
  const [isRefreshingDb, setIsRefreshingDb] = useState(false);
  const [aiSuccessMessage, setAiSuccessMessage] = useState<string | null>(null);
  const successTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const totalCustomerDbRows = React.useMemo(
    () =>
      customers.reduce(
        (sum, entry) => sum + (entry.orders && entry.orders.length > 0 ? entry.orders.length : 1),
        0
      ),
    [customers]
  );

  useEffect(() => {
    return () => {
      if (successTimeoutRef.current) {
        clearTimeout(successTimeoutRef.current);
      }
    };
  }, []);

  const showAiSuccessToast = (msg: string) => {
    setAiSuccessMessage(msg);
    if (successTimeoutRef.current) {
      clearTimeout(successTimeoutRef.current);
    }
    successTimeoutRef.current = setTimeout(() => {
      setAiSuccessMessage(null);
    }, 4500);
  };

  const parseRefList = (val?: string): string[] => {
    if (!val?.trim()) return [];
    return Array.from(
      new Set(
        val
          .split(/\s*(?:,|&)\s*/)
          .map((s) => s.trim())
          .filter(Boolean)
      )
    );
  };

  const resolveSmartSubjectReference = (
    poNumbers: string[],
    invoiceNumbers: string[]
  ): {
    poInvoiceType: PoInvoiceTypeOption;
    poNumber: string;
    invoiceNumber: string;
    allPoNumbers: string[];
    allInvoiceNumbers: string[];
  } => {
    const hasPo = poNumbers.length > 0;
    const hasInv = invoiceNumbers.length > 0;
    const formattedPo = formatListWithAmpersand(poNumbers);
    const formattedInv = formatListWithAmpersand(invoiceNumbers);

    if (hasPo && hasInv) {
      return {
        poInvoiceType: 'PO_AND_INVOICE',
        poNumber: formattedPo,
        invoiceNumber: formattedInv,
        allPoNumbers: poNumbers,
        allInvoiceNumbers: invoiceNumbers,
      };
    }
    if (hasPo) {
      return {
        poInvoiceType: 'PO',
        poNumber: formattedPo,
        invoiceNumber: '',
        allPoNumbers: poNumbers,
        allInvoiceNumbers: [],
      };
    }
    if (hasInv) {
      return {
        poInvoiceType: 'Invoice',
        poNumber: '',
        invoiceNumber: formattedInv,
        allPoNumbers: [],
        allInvoiceNumbers: invoiceNumbers,
      };
    }
    return {
      poInvoiceType: 'PO',
      poNumber: '',
      invoiceNumber: '',
      allPoNumbers: [],
      allInvoiceNumbers: [],
    };
  };

  const computeOrdersSummary = (orders: CustomerRecord[]) => {
    const poNumbers: string[] = [];
    const invoiceNumbers: string[] = [];
    const dates: string[] = [];

    for (const ord of orders) {
      const poVal = ord.poNumber?.trim() || (ord.refType === 'PO' ? ord.refNumber?.trim() || '' : '');
      if (poVal && !poNumbers.includes(poVal)) {
        poNumbers.push(poVal);
      }
      const invVal = ord.invoiceNumber?.trim() || (ord.refType === 'Invoice' ? ord.refNumber?.trim() || '' : '');
      if (invVal && !invoiceNumbers.includes(invVal)) {
        invoiceNumbers.push(invVal);
      }
      if (ord.date?.trim()) {
        const d = ord.date.trim();
        if (!dates.includes(d)) dates.push(d);
      }
    }

    let dateRange = '';
    if (dates.length === 1) {
      dateRange = formatDateForCertificate(dates[0]);
    } else if (dates.length > 1) {
      const sorted = [...dates].sort();
      const d1 = formatDateForCertificate(sorted[0]);
      const d2 = formatDateForCertificate(sorted[sorted.length - 1]);
      dateRange = `${d1} to ${d2}`;
    }

    return { poNumbers, invoiceNumbers, dateRange };
  };

  const projectGroups = React.useMemo(() => {
    const map = new Map<string, { projectName: string; orderIndices: number[] }>();
    availableOrders.forEach((ord, idx) => {
      const pName = ord.projectName?.trim() || 'General / No Project';
      if (!map.has(pName)) {
        map.set(pName, { projectName: pName, orderIndices: [] });
      }
      map.get(pName)!.orderIndices.push(idx);
    });
    return Array.from(map.values());
  }, [availableOrders]);

  const getActiveOrdersList = (): CustomerRecord[] => {
    if (availableOrders.length > 0) {
      if (multiOrderMode === 'single') {
        const ord = availableOrders[selectedOrderIndex] || availableOrders[0];
        return ord ? [ord] : [];
      }
      if (multiOrderMode === 'byProject') {
        const targetProj = selectedProjectName || projectGroups[0]?.projectName || 'General / No Project';
        const projIndices = projectGroups.find((g) => g.projectName === targetProj)?.orderIndices || [];
        return availableOrders.filter((_, idx) => projIndices.includes(idx) && checkedOrderIndices.includes(idx));
      }
      return availableOrders.filter((_, idx) => checkedOrderIndices.includes(idx));
    }
    return selectedCustomer ? [selectedCustomer] : [];
  };

  const applyMultiOrderSelection = (
    mode: MultiOrderMode,
    orderIdx: number,
    projName: string,
    checkedIndices: number[],
    allOrders: CustomerRecord[] = availableOrders
  ) => {
    if (allOrders.length === 0) return;

    if (mode === 'single') {
      const ord = allOrders[orderIdx] || allOrders[0];
      const summary = computeOrdersSummary([ord]);
      const smartSubj = resolveSmartSubjectReference(summary.poNumbers, summary.invoiceNumbers);
      const dateDisplay = ord.date ? formatDateForCertificate(ord.date) : '';

      setActiveOrderItems(ord.items || []);
      onChange({
        multiOrderMode: 'single',
        selectedProjectName: ord.projectName?.trim() || '',
        poInvoiceType: smartSubj.poInvoiceType,
        poNumber: smartSubj.poNumber,
        invoiceNumber: smartSubj.invoiceNumber,
        allPoNumbers: smartSubj.allPoNumbers,
        allInvoiceNumbers: smartSubj.allInvoiceNumbers,
        orderDateRange: dateDisplay,
      });
    } else if (mode === 'byProject') {
      const targetProj = projName || projectGroups[0]?.projectName || 'General / No Project';
      const projIndices = projectGroups.find((g) => g.projectName === targetProj)?.orderIndices || [];
      const projOrders = allOrders
        .map((ord, idx) => ({ ord, idx }))
        .filter(({ idx }) => projIndices.includes(idx) && checkedIndices.includes(idx))
        .map((x) => x.ord);

      const summary = computeOrdersSummary(projOrders);
      const smartSubj = resolveSmartSubjectReference(summary.poNumbers, summary.invoiceNumbers);
      const items = projOrders.flatMap((o) => o.items || []);
      setActiveOrderItems(items);

      onChange({
        multiOrderMode: 'byProject',
        selectedProjectName: targetProj === 'General / No Project' ? '' : targetProj,
        poInvoiceType: smartSubj.poInvoiceType,
        poNumber: smartSubj.poNumber,
        invoiceNumber: smartSubj.invoiceNumber,
        allPoNumbers: smartSubj.allPoNumbers,
        allInvoiceNumbers: smartSubj.allInvoiceNumbers,
        orderDateRange: summary.dateRange,
      });
    } else if (mode === 'combined') {
      const checkedOrders = allOrders.filter((_, idx) => checkedIndices.includes(idx));
      const summary = computeOrdersSummary(checkedOrders);
      const smartSubj = resolveSmartSubjectReference(summary.poNumbers, summary.invoiceNumbers);
      const items = checkedOrders.flatMap((o) => o.items || []);
      setActiveOrderItems(items);

      onChange({
        multiOrderMode: 'combined',
        selectedProjectName: '',
        poInvoiceType: smartSubj.poInvoiceType,
        poNumber: smartSubj.poNumber,
        invoiceNumber: smartSubj.invoiceNumber,
        allPoNumbers: smartSubj.allPoNumbers,
        allInvoiceNumbers: smartSubj.allInvoiceNumbers,
        orderDateRange: summary.dateRange,
      });
    }
  };

  const resolveSmartReference = (record: {
    companyName?: string;
    customerName?: string;
    projectName?: string;
  }): { referenceType: ReferenceTypeOption; referenceName: string } => {
    if (record.companyName?.trim()) {
      return { referenceType: 'companyName', referenceName: record.companyName.trim() };
    }
    if (record.customerName?.trim()) {
      return { referenceType: 'customerName', referenceName: record.customerName.trim() };
    }
    if (record.projectName?.trim()) {
      return { referenceType: 'projectName', referenceName: record.projectName.trim() };
    }
    return { referenceType: 'companyName', referenceName: '' };
  };

  const applyExtractedDetails = (
    data: ParsedCustomerDetails,
    successMsg?: string,
    baseRecord?: CustomerRecord
  ) => {
    const cleanAddress = data.formattedAddressBlock?.trim() || formData.customerAddress;

    const resolvedCompanyName = data.companyName?.trim() || baseRecord?.companyName?.trim() || '';
    const resolvedCustomerName = data.customerName?.trim() || baseRecord?.customerName?.trim() || '';
    const resolvedProjectName = data.projectName?.trim() || baseRecord?.projectName?.trim() || '';

    const { referenceType: targetRefType, referenceName: targetRefName } = resolveSmartReference({
      companyName: resolvedCompanyName,
      customerName: resolvedCustomerName,
      projectName: resolvedProjectName,
    });

    const resolvedPo =
      data.poNumber?.trim() ||
      (data.refType === 'PO' ? data.refNumber?.trim() || '' : '') ||
      baseRecord?.poNumber?.trim() ||
      (baseRecord?.refType === 'PO' ? baseRecord?.refNumber?.trim() || '' : '') ||
      '';
    const resolvedInv =
      data.invoiceNumber?.trim() ||
      (data.refType === 'Invoice' ? data.refNumber?.trim() || '' : '') ||
      baseRecord?.invoiceNumber?.trim() ||
      (baseRecord?.refType === 'Invoice' ? baseRecord?.refNumber?.trim() || '' : '') ||
      '';

    const smartSubj = resolveSmartSubjectReference(
      resolvedPo ? [resolvedPo] : [],
      resolvedInv ? [resolvedInv] : []
    );

    setSelectedCustomer({
      ...(baseRecord || { locationAddress: '' }),
      customerName: resolvedCustomerName,
      designation: data.designation?.trim() || baseRecord?.designation?.trim() || '',
      companyName: resolvedCompanyName,
      projectName: resolvedProjectName,
      customerAddress: (data.customerAddress || data.locationAddress || baseRecord?.customerAddress || '').trim(),
      locationAddress: (data.locationAddress || data.customerAddress || baseRecord?.locationAddress || '').trim(),
      poNumber: resolvedPo,
      invoiceNumber: resolvedInv,
      refType: resolvedPo ? 'PO' : (resolvedInv ? 'Invoice' : ''),
      refNumber: resolvedPo || resolvedInv,
      date: data.date?.trim() || baseRecord?.date?.trim() || '',
      items: data.items && data.items.length > 0 ? data.items : (baseRecord?.items || []),
    });

    setHasManuallyEditedReference(false);
    onChange({
      customerAddress: cleanAddress,
      referenceType: targetRefType,
      referenceName: targetRefName,
      poInvoiceType: smartSubj.poInvoiceType,
      poNumber: smartSubj.poNumber,
      invoiceNumber: smartSubj.invoiceNumber,
      allPoNumbers: smartSubj.allPoNumbers,
      allInvoiceNumbers: smartSubj.allInvoiceNumbers,
    });

    setErrors((prev) => ({
      ...prev,
      customerAddress: undefined,
      referenceName: undefined,
      poNumber: undefined,
    }));

    if (successMsg) {
      showAiSuccessToast(successMsg);
    }
  };

  const customerAddressRef = useRef<HTMLTextAreaElement>(null);
  const firstItemInputRef = useRef<HTMLInputElement>(null);
  const itemsSectionRef = useRef<HTMLDivElement>(null);
  const dateRef = useRef<HTMLInputElement>(null);
  const referenceNameRef = useRef<HTMLInputElement>(null);
  const poNumberRef = useRef<HTMLInputElement>(null);
  const invoiceNumberRef = useRef<HTMLInputElement>(null);
  const noteContentRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let active = true;
    loadCatalogItems().then((items) => {
      if (active && items.length > 0) {
        setCatalog(items);
      }
    });
    loadCustomerRecords().then((recs) => {
      if (active) {
        setCustomers(recs);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const isPoCertificate = formData.letterType === 'po_certificate';
  const referenceType: ReferenceTypeOption =
    formData.referenceType === 'companyName' ||
    formData.referenceType === 'customerName' ||
    formData.referenceType === 'projectName'
      ? formData.referenceType
      : 'companyName';
  const poInvoiceType: PoInvoiceTypeOption = formData.poInvoiceType || 'PO';
  const noteOption: NoteOption = formData.noteOption || 'withoutNote';

  // Smart auto-fill for reference name if typing manually (when no selected customer)
  useEffect(() => {
    if (selectedCustomer || hasManuallyEditedReference) return;
    const parsed = parseCustomerAddress(formData.customerAddress);
    let autoRef = '';
    if (referenceType === 'projectName') {
      autoRef = parsed.projectName || '';
    } else if (referenceType === 'customerName') {
      autoRef = parsed.customerName && parsed.customerName !== 'Mr./Ms. [Customer Name]' ? parsed.customerName : '';
    } else {
      autoRef = parsed.companyName && parsed.companyName !== '[Company Name]' ? parsed.companyName : '';
    }
    if (autoRef && autoRef !== formData.referenceName) {
      onChange({ referenceName: autoRef });
    }
  }, [formData.customerAddress, referenceType, hasManuallyEditedReference, selectedCustomer]);

  type InvalidFieldKey = 'customerAddress' | 'referenceName' | 'poNumber' | 'items' | 'noteContent' | 'date';

  const validate = (): InvalidFieldKey | null => {
    const newErrors: typeof errors = {};

    if (!formData.customerAddress.trim()) {
      newErrors.customerAddress = 'Customer / Company address is required.';
    }

    if (!formData.referenceName?.trim()) {
      newErrors.referenceName = isPoCertificate
        ? 'Reference name is required for 2nd paragraph.'
        : 'Reference name is required for 1st paragraph.';
    }

    if (isPoCertificate) {
      if (poInvoiceType === 'PO' && !formData.poNumber?.trim()) {
        newErrors.poNumber = 'PO Number is required.';
      } else if (poInvoiceType === 'Invoice' && !formData.invoiceNumber?.trim()) {
        newErrors.poNumber = 'Invoice Number is required.';
      } else if (poInvoiceType === 'PO_AND_INVOICE' && !formData.poNumber?.trim() && !formData.invoiceNumber?.trim()) {
        newErrors.poNumber = 'Please enter at least a PO Number or Invoice Number.';
      }
    }

    if (!formData.items || formData.items.length === 0) {
      newErrors.items = 'Please add at least one product item.';
    } else {
      const hasValidRow = formData.items.some((item) => {
        return item.description?.trim() || item.itemCode?.trim() || item.productType?.trim();
      });
      if (!hasValidRow) {
        newErrors.items = 'Please enter the Product Description for at least one item.';
      }
    }

    if (noteOption === 'withNote' && !formData.noteContent?.trim()) {
      newErrors.noteContent = 'Note content is required when "With Note" is selected.';
    }

    if (!formData.date.trim()) {
      newErrors.date = 'Date of issue is required.';
    }

    setErrors(newErrors);

    if (newErrors.customerAddress) return 'customerAddress';
    if (isPoCertificate && newErrors.poNumber) return 'poNumber';
    if (newErrors.referenceName) return 'referenceName';
    if (newErrors.items) return 'items';
    if (noteOption === 'withNote' && newErrors.noteContent) return 'noteContent';
    if (newErrors.date) return 'date';
    return null;
  };

  const scrollToAndFocusField = (field: InvalidFieldKey) => {
    requestAnimationFrame(() => {
      let targetEl: HTMLElement | null = null;
      if (field === 'customerAddress') {
        targetEl = customerAddressRef.current;
      } else if (field === 'referenceName') {
        targetEl = referenceNameRef.current;
      } else if (field === 'poNumber') {
        targetEl = poNumberRef.current || invoiceNumberRef.current;
      } else if (field === 'items') {
        targetEl = firstItemInputRef.current || itemsSectionRef.current;
      } else if (field === 'noteContent') {
        targetEl = noteContentRef.current;
      } else if (field === 'date') {
        targetEl = dateRef.current;
      }

      if (!targetEl) return;
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      try {
        targetEl.focus({ preventScroll: true });
      } catch {
        targetEl.focus();
      }
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const firstInvalid = validate();
    if (!firstInvalid) {
      onSubmit();
      return;
    }
    scrollToAndFocusField(firstInvalid);
  };

  const handleRefreshDb = async () => {
    setIsRefreshingDb(true);
    try {
      const freshCustomers = await refreshCustomerRecords();
      setCustomers(freshCustomers);
      showAiSuccessToast(`Customer database refreshed (${freshCustomers.length} records)`);
    } catch {
      // silent
    } finally {
      setIsRefreshingDb(false);
    }
  };

  const handleSelectOrder = (index: number) => {
    setSelectedOrderIndex(index);
    applyMultiOrderSelection('single', index, selectedProjectName, checkedOrderIndices);
    if (errors.poNumber) {
      setErrors((prev) => ({ ...prev, poNumber: undefined }));
    }
  };

  const handleToggleOrderCheck = (index: number) => {
    const nextChecked = checkedOrderIndices.includes(index)
      ? checkedOrderIndices.filter((i) => i !== index)
      : [...checkedOrderIndices, index];

    setCheckedOrderIndices(nextChecked);
    applyMultiOrderSelection(multiOrderMode, selectedOrderIndex, selectedProjectName, nextChecked);
    if (errors.poNumber) {
      setErrors((prev) => ({ ...prev, poNumber: undefined }));
    }
  };

  const handleSelectAllOrders = () => {
    const all = availableOrders.map((_, i) => i);
    setCheckedOrderIndices(all);
    applyMultiOrderSelection(multiOrderMode, selectedOrderIndex, selectedProjectName, all);
  };

  const handleClearAllOrders = () => {
    setCheckedOrderIndices([]);
    applyMultiOrderSelection(multiOrderMode, selectedOrderIndex, selectedProjectName, []);
  };

  const handleSelectProject = (proj: string) => {
    setSelectedProjectName(proj);
    applyMultiOrderSelection('byProject', selectedOrderIndex, proj, checkedOrderIndices);
    if (errors.poNumber) {
      setErrors((prev) => ({ ...prev, poNumber: undefined }));
    }
  };

  const handleMultiOrderModeChange = (mode: MultiOrderMode) => {
    setMultiOrderMode(mode);
    applyMultiOrderSelection(mode, selectedOrderIndex, selectedProjectName, checkedOrderIndices);
  };

  const handleAutoFillItemsFromOrder = () => {
    if (!activeOrderItems || activeOrderItems.length === 0) return;

    const rows = groupBySeries
      ? groupItemsBySeries(activeOrderItems, catalog)
      : deduplicateItems(activeOrderItems, catalog);

    onChange({ items: rows });
    if (errors.items) {
      setErrors((prev) => ({ ...prev, items: undefined }));
    }
    showAiSuccessToast(
      `✨ Auto-filled & deduplicated ${rows.length} items (${groupBySeries ? 'Grouped by Series' : 'Individual items'})!`
    );
  };

  const handleToggleGroupBySeries = () => {
    const nextGroupBySeries = !groupBySeries;
    setGroupBySeries(nextGroupBySeries);

    if (activeOrderItems && activeOrderItems.length > 0 && formData.items && formData.items.length > 0) {
      const rows = nextGroupBySeries
        ? groupItemsBySeries(activeOrderItems, catalog)
        : deduplicateItems(activeOrderItems, catalog);
      onChange({ groupBySeries: nextGroupBySeries, items: rows });
    } else {
      onChange({ groupBySeries: nextGroupBySeries });
    }

    showAiSuccessToast(
      nextGroupBySeries
        ? 'Group by Series ON: Modular Switches and MCBs consolidated'
        : 'Group by Series OFF: Showing individual deduplicated items'
    );
  };

  const handleAiExtractorSuccess = (result: AiExtractorResult) => {
    const { orders, primaryDetails } = result;

    if (orders.length > 0) {
      const mappedOrders: CustomerRecord[] = orders.map((ord, i) => ({
        sno: String(i + 1),
        customerName: ord.customerName,
        designation: ord.designation,
        companyName: ord.companyName,
        projectName: ord.projectName,
        customerAddress: ord.customerAddress,
        locationAddress: ord.customerAddress,
        poNumber: ord.poNumber,
        invoiceNumber: ord.invoiceNumber,
        date: ord.date,
        refType: ord.poNumber ? 'PO' : (ord.invoiceNumber ? 'Invoice' : ''),
        refNumber: ord.poNumber || ord.invoiceNumber || '',
        items: ord.items || [],
      }));

      setAvailableOrders(mappedOrders);
      setSelectedOrderIndex(0);
      const allIndices = mappedOrders.map((_, i) => i);
      setCheckedOrderIndices(allIndices);

      const firstProj = mappedOrders[0].projectName?.trim() || 'General / No Project';
      setSelectedProjectName(firstProj);
      setActiveOrderItems(mappedOrders[0].items || []);

      if (mappedOrders[0].items && mappedOrders[0].items.length > 0) {
        const hasOnlyBlank =
          !formData.items ||
          formData.items.length === 0 ||
          (formData.items.length === 1 &&
            !formData.items[0].description?.trim() &&
            !formData.items[0].itemCode?.trim());
        if (hasOnlyBlank) {
          const autoRows = groupBySeries
            ? groupItemsBySeries(mappedOrders[0].items, catalog)
            : deduplicateItems(mappedOrders[0].items, catalog);
          onChange({ items: autoRows });
        }
      }
    }

    applyExtractedDetails(primaryDetails, '✨ Extracted customer & order details with AI!');
  };

  const handleSelectCustomer = async (item: IndexedCustomerRecord) => {
    const orders = item.orders && item.orders.length > 0 ? item.orders : [item.record];
    const primaryRecord = orders[0];
    setSelectedCustomer(primaryRecord);
    setAvailableOrders(orders);
    setSelectedOrderIndex(0);
    const allIndices = orders.map((_, i) => i);
    setCheckedOrderIndices(allIndices);

    const firstProj = orders[0].projectName?.trim() || 'General / No Project';
    setSelectedProjectName(firstProj);

    const hasCustomerName = Boolean(primaryRecord.customerName?.trim());

    // 1. Populate Customer Address cleanly in order: customerName (or "The Manager"), designation, companyName, projectName, customerAddress
    const addrLines: string[] = [];
    const addUnique = (val?: string) => {
      const trimmed = val?.trim();
      if (!trimmed) return;
      if (!addrLines.some((line) => line.toLowerCase() === trimmed.toLowerCase())) {
        addrLines.push(trimmed);
      }
    };

    if (!hasCustomerName) {
      // Default to "The Manager" above Company Name when no individual customerName exists
      addrLines.push('The Manager');
    } else {
      addUnique(primaryRecord.customerName);
    }

    addUnique(primaryRecord.designation);
    addUnique(primaryRecord.companyName);
    addUnique(primaryRecord.projectName);

    const rawAddr = primaryRecord.customerAddress || primaryRecord.locationAddress;
    if (rawAddr) {
      const splitLines = rawAddr.split('\n').map((l) => l.trim()).filter(Boolean);
      for (const line of splitLines) {
        addUnique(line);
      }
    }

    const cleanAddress = addrLines.join('\n');

    // 2. Smart default selection: priority Company Name -> Customer Name -> Project Name
    const { referenceType: bestRefType, referenceName: bestRefName } = resolveSmartReference(primaryRecord);

    // 3. Smart Subject Reference auto-fill (PO, Invoice, or PO + Invoice)
    const primarySummary = computeOrdersSummary([primaryRecord]);
    const smartSubj = resolveSmartSubjectReference(primarySummary.poNumbers, primarySummary.invoiceNumbers);

    const formUpdates: Partial<WarrantyFormData> = {
      customerAddress: cleanAddress,
      referenceType: bestRefType,
      referenceName: bestRefName,
      poInvoiceType: smartSubj.poInvoiceType,
      poNumber: smartSubj.poNumber,
      invoiceNumber: smartSubj.invoiceNumber,
      multiOrderMode: 'single',
      allPoNumbers: smartSubj.allPoNumbers,
      allInvoiceNumbers: smartSubj.allInvoiceNumbers,
      orderDateRange: primaryRecord.date ? formatDateForCertificate(primaryRecord.date) : '',
      groupBySeries: groupBySeries,
    };

    setActiveOrderItems(primaryRecord.items || []);

    if (primaryRecord.items && primaryRecord.items.length > 0) {
      const hasOnlyBlank =
        !formData.items ||
        formData.items.length === 0 ||
        (formData.items.length === 1 &&
          !formData.items[0].description?.trim() &&
          !formData.items[0].itemCode?.trim());
      if (hasOnlyBlank) {
        formUpdates.items = groupBySeries
          ? groupItemsBySeries(primaryRecord.items, catalog)
          : deduplicateItems(primaryRecord.items, catalog);
      }
    }

    setHasManuallyEditedReference(false);
    onChange(formUpdates);
    setErrors((prev) => ({
      ...prev,
      customerAddress: undefined,
      referenceName: undefined,
      poNumber: undefined,
      items: formUpdates.items ? undefined : prev.items,
    }));

    // Smart AI Auto-Extract on Dropdown Selection
    if (isUnstructuredCustomerRecord(primaryRecord) && (!primaryRecord.items || primaryRecord.items.length === 0)) {
      setIsAiExtractingDropdown(true);
      try {
        const bodyParts = [
          primaryRecord.customerName,
          primaryRecord.designation,
          primaryRecord.companyName,
          primaryRecord.projectName,
          primaryRecord.customerAddress || primaryRecord.locationAddress,
          primaryRecord.poNumber,
          primaryRecord.invoiceNumber,
        ].filter(Boolean);

        const extracted = await parseCustomerWithAi({
          subject: primaryRecord.emailSubject?.trim() || undefined,
          bodyText: bodyParts.join('\n') || undefined,
        });

        applyExtractedDetails(
          extracted,
          '✨ Address & PO details automatically extracted with AI',
          primaryRecord
        );
      } catch {
        // fail silently
      } finally {
        setIsAiExtractingDropdown(false);
      }
    }
  };

  const handleSelectLetterType = (type: 'declaration' | 'po_certificate') => {
    const update: Partial<WarrantyFormData> = {
      letterType: type,
    };

    if (type === 'po_certificate' && !formData.poNumber?.trim() && !formData.invoiceNumber?.trim()) {
      const activeOrders = getActiveOrdersList();
      if (activeOrders.length > 0) {
        const summary = computeOrdersSummary(activeOrders);
        const smartSubj = resolveSmartSubjectReference(summary.poNumbers, summary.invoiceNumbers);
        update.poInvoiceType = smartSubj.poInvoiceType;
        update.poNumber = smartSubj.poNumber;
        update.invoiceNumber = smartSubj.invoiceNumber;
        update.allPoNumbers = smartSubj.allPoNumbers;
        update.allInvoiceNumbers = smartSubj.allInvoiceNumbers;
      }
    }

    onChange(update);
    setErrors({});
  };

  const handleSubjectReferenceTypeChange = (newType: PoInvoiceTypeOption) => {
    const activeOrders = getActiveOrdersList();

    if (activeOrders.length > 0) {
      const summary = computeOrdersSummary(activeOrders);
      const dbPoVal = formatListWithAmpersand(summary.poNumbers);
      const dbInvVal = formatListWithAmpersand(summary.invoiceNumbers);

      if (newType === 'PO') {
        onChange({
          poInvoiceType: 'PO',
          poNumber: dbPoVal,
          invoiceNumber: '',
          allPoNumbers: summary.poNumbers,
          allInvoiceNumbers: [],
        });
      } else if (newType === 'Invoice') {
        onChange({
          poInvoiceType: 'Invoice',
          poNumber: '',
          invoiceNumber: dbInvVal,
          allPoNumbers: [],
          allInvoiceNumbers: summary.invoiceNumbers,
        });
      } else {
        onChange({
          poInvoiceType: 'PO_AND_INVOICE',
          poNumber: dbPoVal,
          invoiceNumber: dbInvVal,
          allPoNumbers: summary.poNumbers,
          allInvoiceNumbers: summary.invoiceNumbers,
        });
      }
    } else {
      // No database record selected: keep fields clean with zero stale cross-field leakage
      if (newType === 'PO') {
        onChange({
          poInvoiceType: 'PO',
          poNumber: formData.poNumber || '',
          allPoNumbers: parseRefList(formData.poNumber),
          allInvoiceNumbers: [],
        });
      } else if (newType === 'Invoice') {
        onChange({
          poInvoiceType: 'Invoice',
          invoiceNumber: formData.invoiceNumber || '',
          allPoNumbers: [],
          allInvoiceNumbers: parseRefList(formData.invoiceNumber),
        });
      } else {
        onChange({
          poInvoiceType: 'PO_AND_INVOICE',
          poNumber: formData.poNumber || '',
          invoiceNumber: formData.invoiceNumber || '',
          allPoNumbers: parseRefList(formData.poNumber),
          allInvoiceNumbers: parseRefList(formData.invoiceNumber),
        });
      }
    }

    if (errors.poNumber) {
      setErrors((prev) => ({ ...prev, poNumber: undefined }));
    }
  };

  const handleReferenceTypeChange = (newRefType: ReferenceTypeOption) => {
    let nextName = '';

    if (selectedCustomer) {
      if (newRefType === 'companyName' && selectedCustomer.companyName?.trim()) {
        nextName = selectedCustomer.companyName.trim();
      } else if (newRefType === 'customerName' && selectedCustomer.customerName?.trim()) {
        nextName = selectedCustomer.customerName.trim();
      } else if (newRefType === 'projectName' && selectedCustomer.projectName?.trim()) {
        nextName = selectedCustomer.projectName.trim();
      }
    } else {
      // Fallback if manual entry
      const parsed = parseCustomerAddress(formData.customerAddress);
      if (newRefType === 'projectName' && parsed.projectName?.trim()) {
        nextName = parsed.projectName.trim();
      } else if (newRefType === 'customerName' && parsed.customerName && parsed.customerName !== 'Mr./Ms. [Customer Name]') {
        nextName = parsed.customerName.trim();
      } else if (newRefType === 'companyName' && parsed.companyName && parsed.companyName !== '[Company Name]') {
        nextName = parsed.companyName.trim();
      }
    }

    // Critical reactive fix: if no record exists for this radio option, value is set to empty ""
    setHasManuallyEditedReference(false);
    onChange({
      referenceType: newRefType,
      referenceName: nextName,
    });
    if (errors.referenceName) {
      setErrors((prev) => ({ ...prev, referenceName: undefined }));
    }
  };

  const handleAddItem = () => {
    onChange({
      items: [...formData.items, { description: '', productBrand: '', warrantyPeriod: '', qty: '' }],
    });
  };

  const handleRemoveItem = (index: number) => {
    if (formData.items.length <= 1) return;
    onChange({
      items: formData.items.filter((_, i) => i !== index),
    });
  };

  const handleItemChange = (index: number, field: keyof ProductItemRow, value: string) => {
    const updated = formData.items.map((item, i) => (i === index ? { ...item, [field]: value } : item));
    onChange({ items: updated });
    if (errors.items) {
      setErrors((prev) => ({ ...prev, items: undefined }));
    }
  };

  const handleSelectCatalogItem = (index: number, catalogItem: CatalogItem, match: CatalogMatch) => {
    const updated = formData.items.map((item, i) => {
      if (i === index) {
        return {
          ...item,
          itemCode: undefined,
          productType: undefined,
          description:
            catalogItem.itemCode && catalogItem.itemName
              ? `${catalogItem.itemCode} - ${catalogItem.itemName}`
              : catalogItem.itemName || catalogItem.itemCode,
          productBrand: match.productBrand,
          warrantyPeriod: match.warrantyPeriod,
          isUnmatched: false,
        };
      }
      return item;
    });
    onChange({ items: updated });
    if (errors.items) {
      setErrors((prev) => ({ ...prev, items: undefined }));
    }
  };

  const handleFillSample = () => {
    setHasManuallyEditedReference(false);
    if (isPoCertificate) {
      onChange({
        letterType: 'po_certificate',
        date: new Date().toISOString().split('T')[0],
        customerAddress: `Mr. Kasun Rajapaksha\nApex Construction & Engineering (Pvt) Ltd\nGrand Horizon Towers Project\nNo. 128, High Level Road, Nugegoda`,
        referenceType: 'projectName',
        referenceName: 'Grand Horizon Towers Project',
        poInvoiceType: 'PO',
        poNumber: 'PO-2026-089',
        invoiceNumber: '',
        allPoNumbers: ['PO-2026-089'],
        allInvoiceNumbers: [],
        noteOption: 'withNote',
        noteContent: 'All electrical accessories must be installed by certified Kevilton electricians.',
        items: [
          { description: 'KEV-DB-08 - Distribution Boards & Enclosures 8-Way', productBrand: 'Circuit Protection Devices', warrantyPeriod: '10 Years', qty: '10 Nos' },
          { description: 'KEV-MOD-01 - Modular Switches and Socket Outlets', productBrand: 'Wiring Devices', warrantyPeriod: '5 Years', qty: '50 Nos' },
        ],
        wordingOverrides: undefined,
      });
    } else {
      onChange({
        letterType: 'declaration',
        date: new Date().toISOString().split('T')[0],
        customerAddress: `Mr. Kasun Rajapaksha\nApex Construction & Engineering (Pvt) Ltd\nNo. 128, High Level Road, Nugegoda`,
        referenceType: 'companyName',
        referenceName: 'Apex Construction & Engineering (Pvt) Ltd',
        noteOption: 'withoutNote',
        noteContent: '',
        items: [
          { description: 'KEV-SW-101 - 1 Gang 1 Way Switch 10A White', productBrand: 'Wiring Devices', warrantyPeriod: '5 Years', qty: '100 Nos' },
          { description: 'KEV-SK-202 - 13A Switched Socket Outlet Single', productBrand: 'Wiring Devices', warrantyPeriod: '2 Years', qty: '80 Nos' },
        ],
        wordingOverrides: undefined,
      });
    }
    setErrors({});
  };

  const handleReset = () => {
    setHasManuallyEditedReference(false);
    setSelectedCustomer(null);
    setAvailableOrders([]);
    setSelectedOrderIndex(0);
    setCheckedOrderIndices([]);
    setActiveOrderItems([]);
    setMultiOrderMode('single');
    setSelectedProjectName('');
    setGroupBySeries(true);
    onChange({
      customerAddress: '',
      date: new Date().toISOString().split('T')[0],
      referenceType: 'companyName',
      referenceName: '',
      poInvoiceType: 'PO',
      poNumber: '',
      invoiceNumber: '',
      multiOrderMode: 'single',
      selectedProjectName: '',
      allPoNumbers: [],
      allInvoiceNumbers: [],
      orderDateRange: '',
      groupBySeries: true,
      noteOption: 'withoutNote',
      noteContent: '',
      items: [{ description: '', productBrand: '', warrantyPeriod: '', qty: '' }],
      wordingOverrides: undefined,
    });
    setErrors({});
  };

  const getRefPlaceholder = () => {
    if (!formData.referenceName?.trim()) {
      return 'No record found — please enter manually';
    }
    if (referenceType === 'projectName') return 'e.g. Grand Horizon Towers Project';
    if (referenceType === 'customerName') return 'e.g. Mr. Kasun Rajapaksha';
    return 'e.g. Apex Construction & Engineering (Pvt) Ltd';
  };

  return (
    <div className="bg-white rounded-3xl shadow-xl shadow-blue-950/5 border border-blue-50/80 p-6 sm:p-8">
      {/* 3-Step Process Indicator */}
      <div className="flex items-center justify-between border-b border-slate-100 pb-6 mb-7">
        <div className="flex items-center gap-2.5">
          <div className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs ${step >= 1 ? 'bg-blue-600 text-white shadow-sm shadow-blue-500/30' : 'bg-slate-200 text-slate-650'}`}>
            1
          </div>
          <span className={`text-xs sm:text-sm font-semibold ${step === 1 ? 'text-blue-600' : 'text-slate-700'}`}>
            Enter Details
          </span>
        </div>

        <div className="h-0.5 w-6 sm:w-12 bg-slate-200" />

        <div className="flex items-center gap-2.5">
          <div className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs ${step >= 2 ? 'bg-blue-600 text-white shadow-sm shadow-blue-500/30' : 'bg-slate-200 text-slate-500'}`}>
            2
          </div>
          <span className={`text-xs sm:text-sm font-medium ${step === 2 ? 'text-blue-600 font-semibold' : 'text-slate-400'}`}>
            Live Preview
          </span>
        </div>

        <div className="h-0.5 w-6 sm:w-12 bg-slate-200" />

        <div className="flex items-center gap-2.5">
          <div className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs ${step >= 3 ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-500/30' : 'bg-slate-200 text-slate-500'}`}>
            3
          </div>
          <span className={`text-xs sm:text-sm font-medium ${step === 3 ? 'text-emerald-600 font-semibold' : 'text-slate-400'}`}>
            Download PDF
          </span>
        </div>
      </div>

      <form onSubmit={handleSubmit} noValidate className="space-y-6">
        {/* ============================================================ */}
        {/* STEP 1: CHOOSE LETTER TYPE FIRST                             */}
        {/* ============================================================ */}
        <div className="bg-slate-50/80 p-5 rounded-2xl border border-slate-200/80">
          <label className="block text-sm font-bold text-slate-900 mb-2">
            Select Letter Type <span className="text-red-500">*</span>
          </label>
          <p className="text-xs text-slate-500 mb-4">
            Choose which warranty letter type you want to generate:
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {/* Option 1: Common Warranty Certificate */}
            <label
              onClick={() => handleSelectLetterType('po_certificate')}
              className={`flex items-start gap-3.5 p-4 rounded-xl border-2 cursor-pointer transition-all duration-150 select-none ${
                isPoCertificate
                  ? 'border-blue-600 bg-blue-50/60 shadow-sm'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <input
                type="radio"
                name="letterTypeRadio"
                value="po_certificate"
                checked={isPoCertificate}
                onChange={() => handleSelectLetterType('po_certificate')}
                className="mt-1 h-4 w-4 text-blue-600 border-slate-300 focus:ring-blue-500"
              />
              <div>
                <span className="font-bold text-slate-900 text-sm block">
                  1. Common Warranty Certificate
                </span>
                <span className="text-xs text-slate-500 mt-0.5 block">
                  Certificate asking: <strong>PO / Invoice No.</strong>, <strong>Product Description</strong>, <strong>Brand</strong>, <strong>Period</strong>
                </span>
              </div>
            </label>

            {/* Option 2: Draft Warranty Certificate */}
            <label
              onClick={() => handleSelectLetterType('declaration')}
              className={`flex items-start gap-3.5 p-4 rounded-xl border-2 cursor-pointer transition-all duration-150 select-none ${
                !isPoCertificate
                  ? 'border-blue-600 bg-blue-50/60 shadow-sm'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <input
                type="radio"
                name="letterTypeRadio"
                value="declaration"
                checked={!isPoCertificate}
                onChange={() => handleSelectLetterType('declaration')}
                className="mt-1 h-4 w-4 text-blue-600 border-slate-300 focus:ring-blue-500"
              />
              <div>
                <span className="font-bold text-slate-900 text-sm block">
                  2. Draft Warranty Certificate
                </span>
                <span className="text-xs text-slate-500 mt-0.5 block">
                  Declaration letter with: <strong>Product Description</strong>, <strong>Product Brand</strong>, <strong>Warranty Period</strong>
                </span>
              </div>
            </label>
          </div>
        </div>

        {/* ============================================================ */}
        {/* STEP 2: CUSTOMER ADDRESS WITH AUTO-SUGGEST                    */}
        {/* ============================================================ */}
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-3 shrink-0">
              <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                <User className="w-5 h-5 stroke-[2.2]" />
              </div>
              <div>
                <label htmlFor="customerAddress" className="block text-sm font-bold text-slate-800 whitespace-nowrap">
                  Customer Address <span className="text-red-500">*</span>
                </label>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleFillSample}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                Fill Sample Data
              </button>
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1 px-2 py-1.5 text-xs text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                title="Clear form"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Clear
              </button>
            </div>

            <div className="flex items-center shrink-0">
              {/* AI Quick Extract Button */}
              <button
                type="button"
                onClick={() => setIsAiBoxOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl border transition-all cursor-pointer shadow-2xs select-none bg-gradient-to-r from-blue-50 to-indigo-50 text-blue-700 hover:text-blue-800 border-blue-200/90 hover:border-blue-300 hover:bg-blue-100/70 whitespace-nowrap"
                title="Extract customer, orders, and items using Gemini AI"
              >
                <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                <span>✨ AI Quick Extract</span>
              </button>
            </div>
          </div>

          {/* AI Extractor Modal */}
          <AiCustomerExtractor
            isOpen={isAiBoxOpen}
            onClose={() => setIsAiBoxOpen(false)}
            onSuccess={handleAiExtractorSuccess}
          />

          {/* Inline Loading Indicator for Dropdown AI extraction */}
          {isAiExtractingDropdown && (
            <div className="flex items-center gap-2 px-3.5 py-2 mb-2 bg-blue-50/90 border border-blue-200/80 rounded-xl text-xs font-semibold text-blue-700 animate-pulse shadow-2xs">
              <Sparkles className="w-3.5 h-3.5 text-blue-600 animate-spin shrink-0" />
              <span>✨ Extracting clean address &amp; PO details...</span>
            </div>
          )}

          {/* Success Banner */}
          {aiSuccessMessage && !isAiBoxOpen && (
            <div className="flex items-center justify-between px-3.5 py-2 mb-2 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-semibold text-emerald-800 animate-fadeIn shadow-2xs">
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                {aiSuccessMessage}
              </span>
              <button
                type="button"
                onClick={() => setAiSuccessMessage(null)}
                className="text-emerald-700 hover:text-emerald-900 text-xs font-bold ml-2 cursor-pointer"
                title="Dismiss"
              >
                ✕
              </button>
            </div>
          )}

          <CustomerAutocomplete
            inputRef={customerAddressRef}
            value={formData.customerAddress}
            customers={customers}
            onChange={(val) => {
              if (selectedCustomer && !val.trim()) {
                setSelectedCustomer(null);
              }
              onChange({ customerAddress: val });
              if (errors.customerAddress) {
                setErrors((prev) => ({ ...prev, customerAddress: undefined }));
              }
            }}
            onSelect={handleSelectCustomer}
            placeholder={'e.g.\nMr. Kasun Rajapaksha\nApex Construction & Engineering (Pvt) Ltd\nNo. 128, High Level Road, Nugegoda'}
            error={errors.customerAddress}
          />
          {errors.customerAddress && (
            <p className="flex items-center gap-1.5 text-xs text-red-600 font-medium mt-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              {errors.customerAddress}
            </p>
          )}

          {/* Compact Trigger Button to Browse Full Customer Database */}
          <div className="mt-2 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setIsDbModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-blue-50 hover:text-blue-700 border border-slate-200 hover:border-blue-200 rounded-xl transition-all cursor-pointer shadow-2xs"
            >
              <Database className="w-3.5 h-3.5 text-blue-600 shrink-0" />
              <span>
                View Customer Database ({totalCustomerDbRows})
              </span>
            </button>
          </div>

          {/* Customer Database Modal Popup */}
          <CustomerDatabaseModal
            isOpen={isDbModalOpen}
            onClose={() => setIsDbModalOpen(false)}
            customers={customers}
            onSelectCustomer={handleSelectCustomer}
            onRefreshDb={handleRefreshDb}
            isRefreshingDb={isRefreshingDb}
          />
        </div>

        {/* ============================================================ */}
        {/* STEP 3A: SUBJECT REFERENCE SELECTION                         */}
        {/* ============================================================ */}
        {isPoCertificate && (
          <div className="bg-slate-50/60 p-5 rounded-2xl border border-slate-200/80 space-y-4">
            <div>
              <label className="block text-sm font-bold text-slate-900 mb-1">
                Subject Reference <span className="text-red-500">*</span>
              </label>
              <p className="text-xs text-slate-500">
                Choose which order reference to display in the letter subject heading:
              </p>
            </div>

            {/* Three Subject Reference Radio Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <label
                onClick={() => handleSubjectReferenceTypeChange('PO')}
                className={`flex items-center gap-2 p-3 rounded-xl border-2 cursor-pointer transition-all select-none ${
                  poInvoiceType === 'PO'
                    ? 'border-blue-600 bg-blue-50/60 shadow-xs'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <input
                  type="radio"
                  name="subjectRefRadio"
                  value="PO"
                  checked={poInvoiceType === 'PO'}
                  onChange={() => handleSubjectReferenceTypeChange('PO')}
                  className="h-4 w-4 text-blue-600 border-slate-300 focus:ring-blue-500 shrink-0"
                />
                <span className="font-bold text-xs text-slate-900 truncate">PO Number</span>
              </label>

              <label
                onClick={() => handleSubjectReferenceTypeChange('Invoice')}
                className={`flex items-center gap-2 p-3 rounded-xl border-2 cursor-pointer transition-all select-none ${
                  poInvoiceType === 'Invoice'
                    ? 'border-blue-600 bg-blue-50/60 shadow-xs'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <input
                  type="radio"
                  name="subjectRefRadio"
                  value="Invoice"
                  checked={poInvoiceType === 'Invoice'}
                  onChange={() => handleSubjectReferenceTypeChange('Invoice')}
                  className="h-4 w-4 text-blue-600 border-slate-300 focus:ring-blue-500 shrink-0"
                />
                <span className="font-bold text-xs text-slate-900 truncate">Invoice Number</span>
              </label>

              <label
                onClick={() => handleSubjectReferenceTypeChange('PO_AND_INVOICE')}
                className={`flex items-center gap-2 p-3 rounded-xl border-2 cursor-pointer transition-all select-none ${
                  poInvoiceType === 'PO_AND_INVOICE'
                    ? 'border-blue-600 bg-blue-50/60 shadow-xs'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <input
                  type="radio"
                  name="subjectRefRadio"
                  value="PO_AND_INVOICE"
                  checked={poInvoiceType === 'PO_AND_INVOICE'}
                  onChange={() => handleSubjectReferenceTypeChange('PO_AND_INVOICE')}
                  className="h-4 w-4 text-blue-600 border-slate-300 focus:ring-blue-500 shrink-0"
                />
                <span className="font-bold text-xs text-slate-900 truncate">PO + Invoice Number</span>
              </label>
            </div>

            {/* Conditional Input Field(s) */}
            <div>
              {poInvoiceType === 'PO' && (
                <div className="relative">
                  <input
                    ref={poNumberRef}
                    type="text"
                    value={formData.poNumber || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      onChange({ poNumber: val, allPoNumbers: parseRefList(val) });
                      if (errors.poNumber) {
                        setErrors((prev) => ({ ...prev, poNumber: undefined }));
                      }
                    }}
                    placeholder="No record found — please enter manually"
                    className={`w-full px-4 py-2.5 text-xs font-semibold text-slate-800 bg-white border rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 transition-all ${
                      errors.poNumber ? 'border-red-400 focus:border-red-500' : 'border-slate-200 focus:border-blue-500 hover:border-slate-300'
                    }`}
                  />
                </div>
              )}

              {poInvoiceType === 'Invoice' && (
                <div className="relative">
                  <input
                    ref={invoiceNumberRef}
                    type="text"
                    value={formData.invoiceNumber || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      onChange({ invoiceNumber: val, allInvoiceNumbers: parseRefList(val) });
                      if (errors.poNumber) {
                        setErrors((prev) => ({ ...prev, poNumber: undefined }));
                      }
                    }}
                    placeholder="No record found — please enter manually"
                    className={`w-full px-4 py-2.5 text-xs font-semibold text-slate-800 bg-white border rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 transition-all ${
                      errors.poNumber ? 'border-red-400 focus:border-red-500' : 'border-slate-200 focus:border-blue-500 hover:border-slate-300'
                    }`}
                  />
                </div>
              )}

              {poInvoiceType === 'PO_AND_INVOICE' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      PO Number
                    </label>
                    <input
                      ref={poNumberRef}
                      type="text"
                      value={formData.poNumber || ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        onChange({ poNumber: val, allPoNumbers: parseRefList(val) });
                        if (errors.poNumber) {
                          setErrors((prev) => ({ ...prev, poNumber: undefined }));
                        }
                      }}
                      placeholder="No record found — please enter manually"
                      className={`w-full px-4 py-2.5 text-xs font-semibold text-slate-800 bg-white border rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 transition-all ${
                        errors.poNumber ? 'border-red-400 focus:border-red-500' : 'border-slate-200 focus:border-blue-500 hover:border-slate-300'
                      }`}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Invoice Number
                    </label>
                    <input
                      ref={invoiceNumberRef}
                      type="text"
                      value={formData.invoiceNumber || ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        onChange({ invoiceNumber: val, allInvoiceNumbers: parseRefList(val) });
                        if (errors.poNumber) {
                          setErrors((prev) => ({ ...prev, poNumber: undefined }));
                        }
                      }}
                      placeholder="No record found — please enter manually"
                      className={`w-full px-4 py-2.5 text-xs font-semibold text-slate-800 bg-white border rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 transition-all ${
                        errors.poNumber ? 'border-red-400 focus:border-red-500' : 'border-slate-200 focus:border-blue-500 hover:border-slate-300'
                      }`}
                    />
                  </div>
                </div>
              )}

              {errors.poNumber && (
                <p className="flex items-center gap-1.5 text-xs text-red-600 font-medium mt-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  {errors.poNumber}
                </p>
              )}
            </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* STEP 3: PARAGRAPH REFERENCE SELECTION                        */}
        {/* ============================================================ */}
        <div className="bg-slate-50/60 p-5 rounded-2xl border border-slate-200/80 space-y-4">
          <div>
            <label className="block text-sm font-bold text-slate-900 mb-1">
              {isPoCertificate ? '2nd Paragraph Reference' : '1st Paragraph Reference'} <span className="text-red-500">*</span>
            </label>
            <p className="text-xs text-slate-500">
              {isPoCertificate
                ? 'Choose which recipient entity to address in the 2nd paragraph of the letter:'
                : 'Choose which recipient entity to address in the 1st paragraph of the letter:'}
            </p>
          </div>

          {/* Three Recipient Addressing Radio Buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <label
              onClick={() => handleReferenceTypeChange('companyName')}
              className={`flex items-center gap-2 p-3 rounded-xl border-2 cursor-pointer transition-all select-none ${
                referenceType === 'companyName'
                  ? 'border-blue-600 bg-blue-50/60 shadow-xs'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <input
                type="radio"
                name="refTypeRadio"
                value="companyName"
                checked={referenceType === 'companyName'}
                onChange={() => handleReferenceTypeChange('companyName')}
                className="h-4 w-4 text-blue-600 border-slate-300 focus:ring-blue-500 shrink-0"
              />
              <span className="font-bold text-xs text-slate-900 truncate">Company Name</span>
            </label>

            <label
              onClick={() => handleReferenceTypeChange('customerName')}
              className={`flex items-center gap-2 p-3 rounded-xl border-2 cursor-pointer transition-all select-none ${
                referenceType === 'customerName'
                  ? 'border-blue-600 bg-blue-50/60 shadow-xs'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <input
                type="radio"
                name="refTypeRadio"
                value="customerName"
                checked={referenceType === 'customerName'}
                onChange={() => handleReferenceTypeChange('customerName')}
                className="h-4 w-4 text-blue-600 border-slate-300 focus:ring-blue-500 shrink-0"
              />
              <span className="font-bold text-xs text-slate-900 truncate">Customer Name</span>
            </label>

            <label
              onClick={() => handleReferenceTypeChange('projectName')}
              className={`flex items-center gap-2 p-3 rounded-xl border-2 cursor-pointer transition-all select-none ${
                referenceType === 'projectName'
                  ? 'border-blue-600 bg-blue-50/60 shadow-xs'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <input
                type="radio"
                name="refTypeRadio"
                value="projectName"
                checked={referenceType === 'projectName'}
                onChange={() => handleReferenceTypeChange('projectName')}
                className="h-4 w-4 text-blue-600 border-slate-300 focus:ring-blue-500 shrink-0"
              />
              <span className="font-bold text-xs text-slate-900 truncate">Project Name</span>
            </label>
          </div>

          {/* Editable text input for reference name with reactive watermark */}
          <div>
            <div className="relative">
              <input
                ref={referenceNameRef}
                type="text"
                value={formData.referenceName || ''}
                onChange={(e) => {
                  setHasManuallyEditedReference(true);
                  onChange({ referenceName: e.target.value });
                  if (errors.referenceName) {
                    setErrors((prev) => ({ ...prev, referenceName: undefined }));
                  }
                }}
                placeholder={getRefPlaceholder()}
                className={`w-full px-4 py-2.5 text-xs font-semibold text-slate-800 bg-white border rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 transition-all ${
                  errors.referenceName ? 'border-red-400 focus:border-red-500' : 'border-slate-200 focus:border-blue-500 hover:border-slate-300'
                }`}
              />
            </div>
            {errors.referenceName && (
              <p className="flex items-center gap-1.5 text-xs text-red-600 font-medium mt-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                {errors.referenceName}
              </p>
            )}
          </div>
        </div>

        {/* ============================================================ */}
        {/* STEP 4: DYNAMIC MULTI-ORDER OPTIONS                          */}
        {/* ============================================================ */}
        {isPoCertificate && availableOrders.length > 1 && (
          <div className="bg-slate-50/60 p-5 rounded-2xl border border-slate-200/80 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5 stroke-[2.2]" />
              </div>
              <div>
                <label className="block text-sm font-bold text-slate-900">
                  Reference Document &amp; Orders <span className="text-red-500">*</span>
                </label>
                <p className="text-xs text-slate-500">
                  Configure single invoice, project-grouped invoices, or combined invoices (up to 20)
                </p>
              </div>
            </div>

            {/* Dynamic Multi-Order Mode Selector for Common Warranty Certificate */}
            <div className="p-4 bg-white border border-blue-200/90 rounded-2xl space-y-3.5 shadow-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                    <Layers2 className="w-4 h-4 text-blue-600 shrink-0" />
                    Dynamic Letter Generation Options ({availableOrders.length} Orders Found)
                  </span>
                  <span className="text-[11px] font-semibold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-full border border-blue-200/60 self-start sm:self-auto">
                    {multiOrderMode === 'single'
                      ? 'Option A: Single Invoice'
                      : multiOrderMode === 'byProject'
                      ? 'Option B: By Project'
                      : 'Option C: Combined Invoices'}
                  </span>
                </div>

                {/* 3 Radio Mode Options */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <label
                    onClick={() => handleMultiOrderModeChange('single')}
                    className={`flex items-start gap-2.5 p-3 rounded-xl border-2 cursor-pointer transition-all select-none ${
                      multiOrderMode === 'single'
                        ? 'border-blue-600 bg-blue-50/60 shadow-xs'
                        : 'border-slate-200 bg-slate-50/50 hover:border-slate-300'
                    }`}
                  >
                    <input
                      type="radio"
                      name="multiOrderModeRadio"
                      value="single"
                      checked={multiOrderMode === 'single'}
                      onChange={() => handleMultiOrderModeChange('single')}
                      className="mt-0.5 h-4 w-4 text-blue-600 border-slate-300 focus:ring-blue-500 shrink-0"
                    />
                    <div>
                      <span className="font-bold text-xs text-slate-900 block">Single Invoice / PO</span>
                      <span className="text-[11px] text-slate-500 block mt-0.5">1 Letter per Invoice</span>
                    </div>
                  </label>

                  <label
                    onClick={() => handleMultiOrderModeChange('byProject')}
                    className={`flex items-start gap-2.5 p-3 rounded-xl border-2 cursor-pointer transition-all select-none ${
                      multiOrderMode === 'byProject'
                        ? 'border-blue-600 bg-blue-50/60 shadow-xs'
                        : 'border-slate-200 bg-slate-50/50 hover:border-slate-300'
                    }`}
                  >
                    <input
                      type="radio"
                      name="multiOrderModeRadio"
                      value="byProject"
                      checked={multiOrderMode === 'byProject'}
                      onChange={() => handleMultiOrderModeChange('byProject')}
                      className="mt-0.5 h-4 w-4 text-blue-600 border-slate-300 focus:ring-blue-500 shrink-0"
                    />
                    <div>
                      <span className="font-bold text-xs text-slate-900 block">By Project</span>
                      <span className="text-[11px] text-slate-500 block mt-0.5">1 Letter per Project (up to 20)</span>
                    </div>
                  </label>

                  <label
                    onClick={() => handleMultiOrderModeChange('combined')}
                    className={`flex items-start gap-2.5 p-3 rounded-xl border-2 cursor-pointer transition-all select-none ${
                      multiOrderMode === 'combined'
                        ? 'border-blue-600 bg-blue-50/60 shadow-xs'
                        : 'border-slate-200 bg-slate-50/50 hover:border-slate-300'
                    }`}
                  >
                    <input
                      type="radio"
                      name="multiOrderModeRadio"
                      value="combined"
                      checked={multiOrderMode === 'combined'}
                      onChange={() => handleMultiOrderModeChange('combined')}
                      className="mt-0.5 h-4 w-4 text-blue-600 border-slate-300 focus:ring-blue-500 shrink-0"
                    />
                    <div>
                      <span className="font-bold text-xs text-slate-900 block">Combined Invoices</span>
                      <span className="text-[11px] text-slate-500 block mt-0.5">1 Letter for Selected Invoices</span>
                    </div>
                  </label>
                </div>

                {/* Sub-view: Option A (Single Invoice Selection) */}
                {multiOrderMode === 'single' && (
                  <div className="space-y-2 pt-1 animate-fadeIn">
                    <span className="text-[11px] font-bold text-slate-700 block">
                      Select which Order to generate certificate for:
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto p-1">
                      {availableOrders.map((ord, idx) => {
                        const isSelected = selectedOrderIndex === idx;
                        const poPart = ord.poNumber?.trim() ? `PO: ${ord.poNumber.trim()}` : '';
                        const invPart = ord.invoiceNumber?.trim() ? `INV: ${ord.invoiceNumber.trim()}` : '';
                        const docText = [poPart, invPart].filter(Boolean).join(' | ') || (ord.refNumber ? `Ref: ${ord.refNumber}` : `Order #${idx + 1}`);
                        const proj = ord.projectName?.trim() ? `[${ord.projectName.trim()}]` : '';
                        const itemCount = ord.items && ord.items.length > 0 ? `${ord.items.length} items` : 'No items';
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => handleSelectOrder(idx)}
                            className={`text-left p-2.5 rounded-lg border text-xs transition-all cursor-pointer flex items-center justify-between ${
                              isSelected
                                ? 'bg-blue-600 text-white border-blue-600 shadow-xs font-semibold'
                                : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300 hover:bg-blue-50/50'
                            }`}
                          >
                            <span className="truncate">
                              <strong className={isSelected ? 'text-blue-100' : 'text-slate-900'}>
                                #{idx + 1}
                              </strong>{' '}
                              — {docText} {proj}
                            </span>
                            <span
                              className={`text-[10px] px-1.5 py-0.5 rounded ml-2 shrink-0 ${
                                isSelected ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {itemCount}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Sub-view: Option B (By Project Selection) */}
                {multiOrderMode === 'byProject' && (
                  <div className="space-y-3 pt-1 animate-fadeIn">
                    <span className="text-[11px] font-bold text-slate-700 block">
                      1. Select Project:
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {projectGroups.map((grp) => {
                        const isSelected = (selectedProjectName || projectGroups[0]?.projectName) === grp.projectName;
                        return (
                          <button
                            key={grp.projectName}
                            type="button"
                            onClick={() => handleSelectProject(grp.projectName)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer border flex items-center gap-1.5 ${
                              isSelected
                                ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                                : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300 hover:bg-blue-50/50'
                            }`}
                          >
                            <span>{grp.projectName}</span>
                            <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${isSelected ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-600'}`}>
                              {grp.orderIndices.length} {grp.orderIndices.length === 1 ? 'order' : 'orders'}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="pt-1">
                      <span className="text-[11px] font-bold text-slate-700 block mb-1.5">
                        2. Invoices included under selected project (toggle checkboxes to include/exclude):
                      </span>
                      <div className="space-y-1.5 max-h-56 overflow-y-auto p-1 bg-slate-50/60 rounded-xl border border-slate-200">
                        {availableOrders.map((ord, idx) => {
                          const activeProj = selectedProjectName || projectGroups[0]?.projectName || 'General / No Project';
                          const pName = ord.projectName?.trim() || 'General / No Project';
                          if (pName !== activeProj) return null;

                          const isChecked = checkedOrderIndices.includes(idx);
                          const poPart = ord.poNumber?.trim() ? `PO: ${ord.poNumber.trim()}` : '';
                          const invPart = ord.invoiceNumber?.trim() ? `INV: ${ord.invoiceNumber.trim()}` : '';
                          const docText = [poPart, invPart].filter(Boolean).join(' | ') || (ord.refNumber ? `Ref: ${ord.refNumber}` : `Order #${idx + 1}`);
                          const datePart = ord.date ? `(${ord.date})` : '';
                          const itemCount = ord.items && ord.items.length > 0 ? `${ord.items.length} items` : 'No items';

                          return (
                            <label
                              key={idx}
                              onClick={() => handleToggleOrderCheck(idx)}
                              className={`flex items-center justify-between p-2 rounded-lg border text-xs cursor-pointer select-none transition-colors ${
                                isChecked ? 'bg-white border-blue-300 shadow-2xs' : 'bg-slate-100/60 border-slate-200 text-slate-400'
                              }`}
                            >
                              <div className="flex items-center gap-2 truncate">
                                {isChecked ? (
                                  <CheckSquare className="w-4 h-4 text-blue-600 shrink-0" />
                                ) : (
                                  <Square className="w-4 h-4 text-slate-400 shrink-0" />
                                )}
                                <span className={`truncate font-semibold ${isChecked ? 'text-slate-900' : 'text-slate-500'}`}>
                                  Order #{idx + 1}: {docText} {datePart}
                                </span>
                              </div>
                              <span className="text-[10px] px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-medium ml-2 shrink-0">
                                {itemCount}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {/* Sub-view: Option C (Combined Invoices Selection) */}
                {multiOrderMode === 'combined' && (
                  <div className="space-y-2 pt-1 animate-fadeIn">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-slate-700">
                        Select which invoices to combine into this single certificate:
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleSelectAllOrders}
                          className="text-[11px] font-bold text-blue-600 hover:text-blue-800 cursor-pointer"
                        >
                          Select All
                        </button>
                        <span className="text-slate-300">|</span>
                        <button
                          type="button"
                          onClick={handleClearAllOrders}
                          className="text-[11px] font-bold text-slate-500 hover:text-slate-700 cursor-pointer"
                        >
                          Clear
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5 max-h-56 overflow-y-auto p-1 bg-slate-50/60 rounded-xl border border-slate-200">
                      {availableOrders.map((ord, idx) => {
                        const isChecked = checkedOrderIndices.includes(idx);
                        const poPart = ord.poNumber?.trim() ? `PO: ${ord.poNumber.trim()}` : '';
                        const invPart = ord.invoiceNumber?.trim() ? `INV: ${ord.invoiceNumber.trim()}` : '';
                        const docText = [poPart, invPart].filter(Boolean).join(' | ') || (ord.refNumber ? `Ref: ${ord.refNumber}` : `Order #${idx + 1}`);
                        const proj = ord.projectName?.trim() ? `— ${ord.projectName.trim()}` : '';
                        const datePart = ord.date ? `(${ord.date})` : '';
                        const itemCount = ord.items && ord.items.length > 0 ? `${ord.items.length} items` : 'No items';

                        return (
                          <label
                            key={idx}
                            onClick={() => handleToggleOrderCheck(idx)}
                            className={`flex items-center justify-between p-2 rounded-lg border text-xs cursor-pointer select-none transition-colors ${
                              isChecked ? 'bg-white border-blue-300 shadow-2xs' : 'bg-slate-100/60 border-slate-200 text-slate-400'
                            }`}
                          >
                            <div className="flex items-center gap-2 truncate">
                              {isChecked ? (
                                <CheckSquare className="w-4 h-4 text-blue-600 shrink-0" />
                              ) : (
                                <Square className="w-4 h-4 text-slate-400 shrink-0" />
                              )}
                              <span className={`truncate font-semibold ${isChecked ? 'text-slate-900' : 'text-slate-500'}`}>
                                #{idx + 1}: {docText} {proj} {datePart}
                              </span>
                            </div>
                            <span className="text-[10px] px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-medium ml-2 shrink-0">
                              {itemCount}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
            </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* STEP 5: PRODUCT ITEMS TABLE & SMART SERIES GROUPING          */}
        {/* ============================================================ */}
        <div ref={itemsSectionRef}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 mb-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
                <Package className="w-5 h-5 stroke-[2.2]" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-800">
                  Product Items Table <span className="text-red-500">*</span>
                </h3>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
              {/* Group by Series toggle */}
              <button
                type="button"
                onClick={handleToggleGroupBySeries}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer border select-none ${
                  groupBySeries
                    ? 'bg-indigo-50 border-indigo-200 text-indigo-700 hover:bg-indigo-100'
                    : 'bg-slate-100 border-slate-200 text-slate-600 hover:bg-slate-200'
                }`}
                title="Consolidate modular switches (1-4 Gang) and MCBs (sorted amp ratings) into single rows"
              >
                {groupBySeries ? (
                  <ToggleRight className="w-4 h-4 text-indigo-600" />
                ) : (
                  <ToggleLeft className="w-4 h-4 text-slate-400" />
                )}
                <span>Group by Series {groupBySeries ? '(ON)' : '(OFF)'}</span>
              </button>

              {activeOrderItems && activeOrderItems.length > 0 && (
                <button
                  type="button"
                  onClick={handleAutoFillItemsFromOrder}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg transition-colors cursor-pointer border border-emerald-200/80 shadow-2xs"
                  title="Auto-fill table with items from selected order(s) with zero item codes and strict deduplication"
                >
                  <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Auto-Fill {activeOrderItems.length} Items from Order(s)</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleAddItem}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors cursor-pointer border border-blue-200/60"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Row
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {formData.items.map((item, index) => (
              <div
                key={index}
                className="p-4 bg-slate-50/70 border border-slate-200 rounded-xl flex flex-col gap-3 transition-all hover:border-slate-300"
              >
                <div className="flex items-start gap-3">
                  <div className="w-7 h-7 rounded-lg bg-white border border-slate-200 text-xs font-bold text-slate-500 flex items-center justify-center shrink-0 mt-5 shadow-xs">
                    #{index + 1}
                  </div>

                  <div className="flex-1">
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-bold text-slate-700">
                        Product Description <span className="text-red-500">*</span>
                      </label>
                      {item.isUnmatched && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200/80 px-1.5 py-0.5 rounded">
                          <AlertCircle className="w-3 h-3 text-amber-600 shrink-0" />
                          Unmatched — check warranty
                        </span>
                      )}
                    </div>
                    <ProductDescriptionAutocomplete
                      inputRef={index === 0 ? firstItemInputRef : undefined}
                      value={item.description || ''}
                      catalog={catalog}
                      onChange={(val) => {
                        handleItemChange(index, 'description', val);
                        if (item.isUnmatched) {
                          const updated = formData.items.map((it, i) =>
                            i === index ? { ...it, isUnmatched: false } : it
                          );
                          onChange({ items: updated });
                        }
                      }}
                      onSelect={(catalogItem, match) => handleSelectCatalogItem(index, catalogItem, match)}
                      placeholder="Enter Item Code or Item Name"
                    />
                  </div>

                  {formData.items.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveItem(index)}
                      className="p-2 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors cursor-pointer shrink-0 mt-5"
                      title="Remove item"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <div className="pl-10 grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200/60">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Product Brand <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={item.productBrand || ''}
                      onChange={(e) => handleItemChange(index, 'productBrand', e.target.value)}
                      placeholder="e.g. Switch & Socket"
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 shadow-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Warranty Period <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={item.warrantyPeriod || ''}
                      onChange={(e) => handleItemChange(index, 'warrantyPeriod', e.target.value)}
                      placeholder="e.g. 5 Years"
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 shadow-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Quantity <span className="text-slate-400 font-normal">(Optional)</span>
                    </label>
                    <input
                      type="text"
                      value={item.qty || ''}
                      onChange={(e) => handleItemChange(index, 'qty', e.target.value)}
                      placeholder="e.g. 10 Nos"
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 shadow-xs"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          {errors.items && (
            <p className="flex items-center gap-1.5 text-xs text-red-600 font-medium mt-2">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              {errors.items}
            </p>
          )}
        </div>

        {/* ============================================================ */}
        {/* STEP 6: TABLE FOOTER NOTE OPTION                             */}
        {/* ============================================================ */}
        <div className="bg-slate-50/60 p-5 rounded-2xl border border-slate-200/80 space-y-4">
          <div>
            <label className="block text-sm font-bold text-slate-900 mb-1">
              Additional Note Below Table
            </label>
            <p className="text-xs text-slate-500">
              Choose whether to include a custom note directly underneath the product items table:
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label
              onClick={() => onChange({ noteOption: 'withoutNote' })}
              className={`flex items-center justify-center gap-2 p-3 rounded-xl border-2 cursor-pointer transition-all select-none ${
                noteOption === 'withoutNote'
                  ? 'border-blue-600 bg-blue-50/60 shadow-xs'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <input
                type="radio"
                name="noteRadio"
                value="withoutNote"
                checked={noteOption === 'withoutNote'}
                onChange={() => onChange({ noteOption: 'withoutNote' })}
                className="h-4 w-4 text-blue-600 border-slate-300 focus:ring-blue-500"
              />
              <span className="font-bold text-xs text-slate-900">Without Note</span>
            </label>

            <label
              onClick={() => onChange({ noteOption: 'withNote' })}
              className={`flex items-center justify-center gap-2 p-3 rounded-xl border-2 cursor-pointer transition-all select-none ${
                noteOption === 'withNote'
                  ? 'border-blue-600 bg-blue-50/60 shadow-xs'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <input
                type="radio"
                name="noteRadio"
                value="withNote"
                checked={noteOption === 'withNote'}
                onChange={() => onChange({ noteOption: 'withNote' })}
                className="h-4 w-4 text-blue-600 border-slate-300 focus:ring-blue-500"
              />
              <span className="font-bold text-xs text-slate-900">With Note</span>
            </label>
          </div>

          {noteOption === 'withNote' && (
            <div className="space-y-1.5 animate-fadeIn pt-1">
              <label htmlFor="noteContent" className="block text-xs font-bold text-slate-700">
                Note Content <span className="text-red-500">*</span>
              </label>
              <textarea
                ref={noteContentRef}
                id="noteContent"
                rows={2}
                value={formData.noteContent || ''}
                onChange={(e) => {
                  onChange({ noteContent: e.target.value });
                  if (errors.noteContent) {
                    setErrors((prev) => ({ ...prev, noteContent: undefined }));
                  }
                }}
                placeholder="e.g. All electrical accessories must be installed by certified Kevilton electricians."
                className={`w-full px-4 py-2.5 text-xs text-slate-800 bg-white border rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 transition-all ${
                  errors.noteContent ? 'border-red-400 focus:border-red-500' : 'border-slate-200 focus:border-blue-500 hover:border-slate-300'
                }`}
              />
              {errors.noteContent && (
                <p className="flex items-center gap-1.5 text-xs text-red-600 font-medium mt-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  {errors.noteContent}
                </p>
              )}
            </div>
          )}
        </div>

        {/* ============================================================ */}
        {/* STEP 7: DATE                                                 */}
        {/* ============================================================ */}
        <div>
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
              <Calendar className="w-5 h-5 stroke-[2.2]" />
            </div>
            <div>
              <label htmlFor="date" className="block text-sm font-bold text-slate-800">
                Date <span className="text-red-500">*</span>
              </label>
              <p className="text-xs text-slate-500">Date of issue for the warranty letter</p>
            </div>
          </div>

          <div className="relative">
            <input
              ref={dateRef}
              type="date"
              id="date"
              value={formData.date}
              onChange={(e) => {
                onChange({ date: e.target.value });
                if (errors.date) {
                  setErrors((prev) => ({ ...prev, date: undefined }));
                }
              }}
              className={`w-full px-4 py-3 text-sm text-slate-800 bg-slate-50/50 border rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 transition-all ${
                errors.date
                  ? 'border-red-400 bg-red-50/20 focus:border-red-500'
                  : 'border-slate-200 focus:border-blue-500 hover:border-slate-300'
              }`}
            />
          </div>
          {errors.date && (
            <p className="flex items-center gap-1.5 text-xs text-red-600 font-medium mt-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              {errors.date}
            </p>
          )}
        </div>

        {/* Submit Button */}
        <div className="pt-3">
          <button
            type="submit"
            disabled={isGenerating}
            className={`w-full py-4 px-6 rounded-2xl font-bold text-base text-white flex items-center justify-center gap-2.5 transition-all shadow-lg cursor-pointer ${
              isGenerating
                ? 'bg-blue-400 cursor-not-allowed shadow-none'
                : 'bg-gradient-to-r from-blue-600 via-[#0066FF] to-blue-700 hover:from-blue-700 hover:to-blue-800 shadow-blue-500/30 hover:shadow-xl hover:shadow-blue-500/40 active:scale-[0.99]'
            }`}
          >
            {isGenerating ? (
              <>
                <svg className="animate-spin -ml-1 mr-2 h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                </svg>
                <span>Processing...</span>
              </>
            ) : (
              <>
                <Send className="w-5 h-5 text-white fill-white/20" />
                <span>Submit &amp; View Live Preview</span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
};
