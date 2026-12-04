import React, {
  useCallback,
  useState,
} from 'react';

import * as Sharing from 'expo-sharing';
import {
  ActivityIndicator,
  Alert,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import Feather from '@expo/vector-icons/Feather';
import { useFocusEffect } from '@react-navigation/native';

import { getInvoiceByIdApi } from '../../api/admin/api';
import {
  colors,
  fonts,
} from '../../styles/theme';
import { generateInvoicePdf } from '../../utils/invoicePdf';
import {
  fontSize,
  hp,
  wp,
} from '../../utils/responsive';

const COMPANY = {
  name: "HEALERS INSTITUTION",
  address: "12-K, Gulberg III, Lahore",
};

const money = (value) => {
  return `PKR ${
    Number(value || 0).toLocaleString("en-PK", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  }`;
};

const dateText = (value) => {
  if (!value) return "—";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "—";

  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
};

const escapeHtml = (value) => {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
};

const durationText = (item) => {
  const quantity = Number(item.quantity) || 1;
  const unit = item.durationUnit || "session";

  return `${quantity} ${unit}${quantity !== 1 ? "s" : ""}`;
};

const getInvoiceHtml = (invoice, logoBase64) => {
  const child = invoice.childId || {};
  const parent = invoice.parentId || {};
  const items = invoice.items || [];

  const subTotal = Number(invoice.subTotal || 0);
  const discount = Number(invoice.discountAmount || 0);
  const tax = Number(invoice.taxAmount || 0);
  const total = Number(invoice.totalAmount || 0);
  const paid = Number(invoice.paidAmount || 0);
  const balance = Number(invoice.balanceDue ?? total - paid);
    const clinic = {
    name: invoice.clinic?.name || "HEALERS INSTITUTION",
    address: invoice.clinic?.address || "",
    phone: invoice.clinic?.phone || "",
    email: invoice.clinic?.email || "",
  };

  const payments = Array.isArray(invoice.payments) ? invoice.payments : [];
  const paymentMethodsHtml =
    (invoice.status === "Paid" || invoice.status === "Partially Paid") && paid > 0
      ? payments.length > 0
        ? `<div class="payment-methods">
            ${payments
              .map(
                (p) =>
                  `<div class="pm-line">• ${escapeHtml(p.paymentMethod || "Other")}: ${escapeHtml(money(p.amount))}${p.paidAt ? ` (${escapeHtml(dateText(p.paidAt))})` : ""}${p.reference ? ` · Ref: ${escapeHtml(p.reference)}` : ""}</div>`
              )
              .join("")}
          </div>`
        : `<div class="payment-methods"><div class="pm-line">Method: Recorded</div></div>`
      : "";

  const stampHtml =
    invoice.status === "Paid" && paidStampBase64
      ? `<div class="stamp-wrap"><img src="data:image/png;base64,${paidStampBase64}" class="paid-stamp-img" alt="PAID" /></div>`
      : invoice.status === "Partially Paid"
        ? `<div class="stamp-wrap">
             <div class="text-stamp partial-stamp">
               <div class="text-stamp-main">PARTIALLY PAID</div>
               <div class="text-stamp-sub">Balance: ${escapeHtml(money(balance))}</div>
             </div>
           </div>`
        : invoice.status === "Cancelled"
          ? `<div class="stamp-wrap">
               <div class="text-stamp cancel-stamp">
                 <div class="text-stamp-main">CANCELLED</div>
                 ${invoice.cancelledAt ? `<div class="text-stamp-sub">${escapeHtml(dateText(invoice.cancelledAt))}</div>` : ""}
               </div>
             </div>`
          : "";

  const rows = items
    .map((item, index) => {
      const itemDiscount = Number(item.discount || 0);

      return `
        <tr>
          <td>${index + 1}</td>
          <td>
            <strong>${escapeHtml(item.serviceName)}</strong>

            ${
        item.description
          ? `<div class="muted">${escapeHtml(item.description)}</div>`
          : ""
      }

            ${
        itemDiscount > 0
          ? `<div class="item-discount">
                    Discount: -${escapeHtml(money(itemDiscount))}
                  </div>`
          : ""
      }
          </td>
          <td>${escapeHtml(durationText(item))}</td>
          <td class="amount">${escapeHtml(money(item.rate))}</td>
          <td class="amount">${escapeHtml(money(item.amount))}</td>
        </tr>
      `;
    })
    .join("");

  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8" />

  <style>
    @page {
      size: A4 portrait;
      margin: 15mm;
    }

    html,
    body {
      margin: 0;
      padding: 0;
      font-family: Arial, Helvetica, sans-serif;
      font-size: 11pt;
      color: #1e293b;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
      text-rendering: geometricPrecision;
    }

    * {
      box-sizing: border-box;
    }

    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      padding-bottom: 28px;
    }

    .company-logo {
  width: 75px;
  height: 75px;
  object-fit: contain;
  display: block;
  margin-bottom: 10px;
}

    .company {
      color: #07588d;
      font-size: 17pt;
      font-weight: bold;
      margin-bottom: 9px;
    }

    .address {
      font-size: 10pt;
    }

    .invoice-title {
      font-size: 26pt;
      font-weight: 400;
      letter-spacing: 1px;
      text-align: right;
    }

    .muted {
      color: #94a3b8;
      font-size: 9pt;
      margin-top: 5px;
    }

    .balance {
      text-align: right;
      margin-top: 20px;
    }

    .balance strong {
      font-size: 17pt;
    }

    .details {
      display: flex;
      justify-content: space-between;
      margin: 25px 0 30px;
    }

    .details > div {
      width: 46%;
    }

    .label {
      color: #94a3b8;
      font-size: 9pt;
      margin-bottom: 6px;
    }

    .detail-line {
      margin-bottom: 8px;
      font-size: 10pt;
    }

    table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
    }

    thead {
      display: table-header-group;
    }

    tr {
      page-break-inside: avoid;
    }

    th {
      background: #176b9e;
      color: white;
      text-align: left;
      padding: 11px 7px;
      font-size: 9pt;
      font-weight: normal;
    }

    td {
      padding: 14px 7px;
      border-bottom: 1px solid #e2e8f0;
      vertical-align: top;
      font-size: 9pt;
      overflow-wrap: anywhere;
    }

    th:first-child,
    td:first-child {
      width: 6%;
    }

    th:nth-child(2),
    td:nth-child(2) {
      width: 39%;
    }

    th:nth-child(3),
    td:nth-child(3) {
      width: 18%;
    }

    th:nth-child(4),
    td:nth-child(4) {
      width: 18%;
    }

    th:nth-child(5),
    td:nth-child(5) {
      width: 19%;
    }

    .amount {
      text-align: right;
    }

    .item-discount {
      margin-top: 6px;
      color: #dc2626;
      font-size: 9pt;
    }

    .totals {
      width: 53%;
      margin: 30px 0 35px auto;
      page-break-inside: avoid;
    }

    .total-row {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      padding: 8px 0;
      font-size: 10pt;
    }

    .total-row span:last-child {
      text-align: right;
    }

    .grand {
      font-weight: bold;
      font-size: 12pt;
    }

    .paid {
      color: #e54848;
    }

    .due {
      background: #f1f3f5;
      padding: 12px;
      font-weight: bold;
    }

    .section {
      margin-top: 22px;
      page-break-inside: avoid;
    }

    .section-title {
      color: #64748b;
      margin-bottom: 8px;
      font-size: 10pt;
    }

    .section-body {
      line-height: 1.6;
      font-size: 10pt;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
          .clinic-meta { font-size: 9.5pt; color: #475569; margin-top: 3px; }
    .totals-wrapper { position: relative; margin: 28px 0 32px; page-break-inside: avoid; display: flex; justify-content: space-between; align-items: center; gap: 18px; }
    .stamp-wrap { flex: 1; display: flex; justify-content: center; align-items: center; }
    .paid-stamp-img { width: 128px; height: 128px; object-fit: contain; transform: rotate(-14deg); opacity: 0.9; }
    .text-stamp { border: 3.5px double; border-radius: 10px; padding: 10px 18px; text-align: center; transform: rotate(-12deg); display: inline-block; }
    .partial-stamp { border-color: #b45309; color: #b45309; background: rgba(254, 243, 199, 0.45); }
    .cancel-stamp { border-color: #b91c1c; color: #b91c1c; background: rgba(254, 226, 226, 0.45); }
    .text-stamp-main { font-size: 14pt; font-weight: 800; letter-spacing: 1.5px; }
    .text-stamp-sub { font-size: 8.5pt; font-weight: 600; margin-top: 3px; }
    .payment-methods { margin: -2px 0 8px; padding-left: 4px; color: #475569; font-size: 8.5pt; }
    .pm-line { margin-top: 2px; }
    .cancel-reason-box { margin-top: 30px; padding: 12px 14px; border-left: 4px solid #dc2626; background: #fef2f2; border-radius: 6px; page-break-inside: avoid; }
    .cancel-reason-title { color: #991b1b; font-size: 9.5pt; font-weight: bold; margin-bottom: 4px; }
    .cancel-reason-text { color: #7f1d1d; font-size: 9.5pt; line-height: 1.5; }

    .footer {
      margin-top: 35px;
      border-top: 1px solid #e2e8f0;
      padding-top: 12px;
      color: #94a3b8;
      text-align: center;
      font-size: 9pt;
    }
  </style>
</head>

<body>
  <div class="header">
    <div>
    ${
    logoBase64
      ? `<img
             src="data:image/png;base64,${logoBase64}"
             class="company-logo"
             alt="Company Logo"
           />`
      : ""
  }

    <div class="company">${escapeHtml(clinic.name)}</div>
    ${clinic.address ? `<div class="address">${escapeHtml(clinic.address)}</div>` : ""}
    ${clinic.phone ? `<div class="clinic-meta">Phone: ${escapeHtml(clinic.phone)}</div>` : ""}
    ${clinic.email ? `<div class="clinic-meta">Email: ${escapeHtml(clinic.email)}</div>` : ""}
  </div>

    <div>
      <div class="invoice-title">INVOICE</div>

      <div class="muted" style="text-align:right">
        # ${escapeHtml(invoice.invoiceNumber)}
      </div>

      <div class="balance">
        <div class="label">Balance Due</div>
        <strong>${escapeHtml(money(balance))}</strong>
      </div>
    </div>
  </div>

  <div class="details">
    <div>
      <div class="label">Student Details</div>

      <div class="detail-line">
        <strong>
          ${escapeHtml(child.fullName || invoice.childName || "—")}
        </strong>
      </div>

      ${
    child.grade
      ? `<div class="detail-line">${escapeHtml(child.grade)}</div>`
      : ""
  }

      <div class="label" style="margin-top:18px">
        Bill To (Parent/Guardian)
      </div>

      <div class="detail-line">
        <strong>
          ${
    escapeHtml(
      parent.fullName
        || child.fatherName
        || invoice.parentName
        || "—",
    )
  }
        </strong>
      </div>

      <div class="detail-line">
        ${escapeHtml(parent.address || child.address || "")}
      </div>
    </div>

    <div>
      <div class="detail-line">
        <span class="label">Invoice Date:</span>
        ${escapeHtml(dateText(invoice.invoiceDate))}
      </div>

      <div class="detail-line">
        <span class="label">Due Date:</span>
        ${escapeHtml(dateText(invoice.dueDate))}
      </div>

      <div class="detail-line">
        <span class="label">Ref#:</span>
        ${escapeHtml(invoice.referenceNumber || "—")}
      </div>

      <div class="detail-line">
        <span class="label">Status:</span>
        ${escapeHtml(invoice.status || "Pending")}
      </div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th>#</th>
        <th>Service & Date</th>
        <th>Duration</th>
        <th>Rate</th>
        <th>Amount</th>
      </tr>
    </thead>

    <tbody>
      ${rows}
    </tbody>
  </table>

    <div class="totals-wrapper">
    ${stampHtml}
    <div class="totals" style="margin: 0;">
      <div class="total-row">
        <span>Sub Total</span>
        <span>${escapeHtml(money(subTotal))}</span>
      </div>
      ${discount > 0 ? `<div class="total-row"><span>Discount</span><span>-${escapeHtml(money(discount))}</span></div>` : ""}
      <div class="total-row">
        <span>Tax (${Number(invoice.taxPercentage || 0)}%)</span>
        <span>${escapeHtml(money(tax))}</span>
      </div>
      <div class="total-row grand">
        <span>Total</span>
        <span>${escapeHtml(money(total))}</span>
      </div>
      <div class="total-row paid">
        <span>Payment Received</span>
        <span>-${escapeHtml(money(paid))}</span>
      </div>
      ${paymentMethodsHtml}
      <div class="total-row due">
        <span>Balance Due</span>
        <span>${escapeHtml(money(balance))}</span>
      </div>
    </div>
  </div>

  ${
    invoice.status === "Cancelled" && invoice.cancellationReason
      ? `<div class="cancel-reason-box">
           <div class="cancel-reason-title">Cancellation Reason</div>
           <div class="cancel-reason-text">${escapeHtml(invoice.cancellationReason)}</div>
         </div>`
      : ""
  }

  ${
    invoice.clinicalSummary
      ? `
        <div class="section">
          <div class="section-title">Clinical Summary</div>
          <div class="section-body">
            ${escapeHtml(invoice.clinicalSummary)}
          </div>
        </div>
      `
      : ""
  }

  ${
    invoice.notes
      ? `
        <div class="section">
          <div class="section-title">Notes</div>
          <div class="section-body">
            ${escapeHtml(invoice.notes)}
          </div>
        </div>
      `
      : ""
  }

  ${
    invoice.termsAndConditions
      ? `
        <div class="section">
          <div class="section-title">Terms & Conditions</div>
          <div class="section-body">
            ${escapeHtml(invoice.termsAndConditions)}
          </div>
        </div>
      `
      : ""
  }

  <div class="footer">
    ${escapeHtml(clinic.name)} •
    ${escapeHtml(invoice.invoiceNumber)}
  </div>
</body>
</html>
`;
};

const DetailRow = ({ label, value }) => (
  <View style={styles.detailRow}>
    <Text style={styles.detailLabel}>{label}</Text>
    <Text style={styles.detailValue}>{value || "—"}</Text>
  </View>
);

const TotalRow = ({
  label,
  value,
  bold,
  danger,
  background,
}) => (
  <View
    style={[
      styles.totalRow,
      background && styles.balanceRow,
    ]}
  >
    <Text
      style={[
        styles.totalLabel,
        bold && styles.bold,
        danger && styles.danger,
      ]}
    >
      {label}
    </Text>

    <Text
      style={[
        styles.totalValue,
        bold && styles.bold,
        danger && styles.danger,
      ]}
    >
      {value}
    </Text>
  </View>
);

export default function InvoiceViewScreen({ navigation, route }) {
  const invoiceId = route.params?.invoiceId;
  const previewInvoice = route.params?.previewInvoice || null;
  const isPreview = Boolean(previewInvoice && !invoiceId);

  const [invoice, setInvoice] = useState(previewInvoice);
  const [loading, setLoading] = useState(!previewInvoice);
  const [downloading, setDownloading] = useState(false);

  const loadInvoice = useCallback(async () => {
    if (previewInvoice && !invoiceId) {
      setInvoice(previewInvoice);
      setLoading(false);
      return;
    }

    try {
      setLoading(true);

      if (!invoiceId) {
        throw new Error("Invoice ID is missing.");
      }

      const result = await getInvoiceByIdApi(invoiceId);

      if (!result?.success) {
        throw new Error(result?.message || "Invoice not found.");
      }

      setInvoice(result.data);
    } catch (error) {
      console.log("getInvoiceById error:", error);

      Alert.alert(
        "Error",
        error?.response?.data?.message
          || error?.message
          || "Unable to load invoice.",
      );
    } finally {
      setLoading(false);
    }
  }, [invoiceId, previewInvoice]);

  useFocusEffect(
    useCallback(() => {
      loadInvoice();
    }, [loadInvoice]),
  );

  const handleDownloadPdf = async () => {
    if (!invoice || downloading) return;

    try {
      setDownloading(true);

      const uri = await generateInvoicePdf(invoice);

      const canShare = await Sharing.isAvailableAsync();
      if (!canShare) {
        Alert.alert("PDF Created", "Invoice PDF saved successfully.");
        return;
      }

      await Sharing.shareAsync(uri, {
        mimeType: "application/pdf",
        UTI: "com.adobe.pdf",
        dialogTitle: `Invoice ${invoice.invoiceNumber}`,
      });
    } catch (error) {
      Alert.alert("Error", error?.message || "Failed to download invoice PDF.");
    } finally {
      setDownloading(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.screen}>

        <View style={styles.center}>
          <ActivityIndicator
            size="large"
            color={colors.primary}
          />

          <Text style={styles.loadingText}>
            Loading invoice...
          </Text>
        </View>
      </View>
    );
  }

  if (!invoice) {
    return (
      <View style={styles.screen}>

        <View style={styles.center}>
          <Feather
            name="file-text"
            size={fontSize(42)}
            color="#94A3B8"
          />

          <Text style={styles.loadingText}>
            Invoice not available
          </Text>

          <TouchableOpacity
            onPress={loadInvoice}
            style={styles.retryButton}
          >
            <Text style={styles.retryText}>
              Try Again
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const child = invoice.childId || {};
  const parent = invoice.parentId || {};
  const invoiceItems = invoice.items || [];

  const subTotal = Number(invoice.subTotal || 0);
  const discount = Number(invoice.discountAmount || 0);
  const tax = Number(invoice.taxAmount || 0);
  const total = Number(invoice.totalAmount || 0);
  const paid = Number(invoice.paidAmount || 0);
  const balance = Number(invoice.balanceDue ?? total - paid);

  return (
    <View style={styles.screen}>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.invoicePaper}>
          <View style={styles.invoiceHeader}>
            <View style={styles.companySection}>
              <Image
                source={require("../../asstes/logo.png")}
                style={styles.logo}
                resizeMode="contain"
              />

              <Text style={styles.companyName}>
                {invoice.clinic?.name || "HEALERS INSTITUTION"}
              </Text>
              {!!invoice.clinic?.address && (
                <Text style={styles.companyAddress}>{invoice.clinic.address}</Text>
              )}
              {!!invoice.clinic?.phone && (
                <Text style={styles.companyAddress}>Phone: {invoice.clinic.phone}</Text>
              )}
              {!!invoice.clinic?.email && (
                <Text style={styles.companyAddress}>Email: {invoice.clinic.email}</Text>
              )}
            </View>

            <View style={styles.invoiceHeading}>
              <Text style={styles.invoiceTitle}>
                INVOICE
              </Text>

              <Text style={styles.invoiceNumber}>
                # {invoice.invoiceNumber}
              </Text>

              <Text style={styles.balanceHeaderLabel}>
                Balance Due
              </Text>

              <Text style={styles.balanceHeaderValue}>
                {money(balance)}
              </Text>

              <Text style={styles.statusText}>
                {invoice.status || "Pending"}
              </Text>
            </View>
          </View>

          <View style={styles.detailsSection}>
            <View style={styles.studentSection}>
              <Text style={styles.sectionLabel}>
                Student Details
              </Text>

              <Text style={styles.personName}>
                {child.fullName || invoice.childName || "—"}
              </Text>

              {!!child.grade && (
                <Text style={styles.smallText}>
                  {child.grade}
                </Text>
              )}

              <Text
                style={[
                  styles.sectionLabel,
                  styles.billToLabel,
                ]}
              >
                Bill To (Parent/Guardian)
              </Text>

              <Text style={styles.personName}>
                {parent.fullName
                  || child.fatherName
                  || invoice.parentName
                  || "—"}
              </Text>

              <Text style={styles.smallText}>
                {parent.address || child.address || ""}
              </Text>
            </View>

            <View style={styles.invoiceMeta}>
              <DetailRow
                label="Invoice Date"
                value={dateText(invoice.invoiceDate)}
              />

              <DetailRow
                label="Due Date"
                value={dateText(invoice.dueDate)}
              />

              <DetailRow
                label="Ref#"
                value={invoice.referenceNumber}
              />
            </View>
          </View>

          <View style={styles.tableHeader}>
            <Text
              style={[
                styles.tableHeadingText,
                styles.colNumber,
              ]}
            >
              #
            </Text>

            <Text
              style={[
                styles.tableHeadingText,
                styles.colService,
              ]}
            >
              Service & Date
            </Text>

            <Text
              style={[
                styles.tableHeadingText,
                styles.colDuration,
              ]}
            >
              Duration
            </Text>

            <Text
              style={[
                styles.tableHeadingText,
                styles.colRate,
              ]}
            >
              Rate
            </Text>

            <Text
              style={[
                styles.tableHeadingText,
                styles.colAmount,
              ]}
            >
              Amount
            </Text>
          </View>

          {invoiceItems.map((item, index) => (
            <View
              key={String(item._id || index)}
              style={styles.tableRow}
            >
              <Text
                style={[
                  styles.cellText,
                  styles.colNumber,
                ]}
              >
                {index + 1}
              </Text>

              <View style={styles.colService}>
                <Text style={styles.serviceName}>
                  {item.serviceName}
                </Text>

                {!!item.description && (
                  <Text style={styles.serviceDescription}>
                    {item.description}
                  </Text>
                )}

                {Number(item.discount || 0) > 0 && (
                  <Text style={styles.itemDiscount}>
                    Discount: -{money(item.discount)}
                  </Text>
                )}
              </View>

              <Text
                style={[
                  styles.cellText,
                  styles.colDuration,
                ]}
              >
                {durationText(item)}
              </Text>

              <Text
                style={[
                  styles.cellText,
                  styles.colRate,
                ]}
              >
                {money(item.rate)}
              </Text>

              <Text
                style={[
                  styles.cellText,
                  styles.colAmount,
                ]}
              >
                {money(item.amount)}
              </Text>
            </View>
          ))}

          <View style={styles.totalsSection}>
            <TotalRow
              label="Sub Total"
              value={money(subTotal)}
            />

            {discount > 0 && (
              <TotalRow
                label="Discount"
                value={`-${money(discount)}`}
              />
            )}

            <TotalRow
              label={`Tax (${Number(invoice.taxPercentage || 0)}%)`}
              value={money(tax)}
            />

            <TotalRow
              label="Total"
              value={money(total)}
              bold
            />

            <TotalRow
              label="Payment Received"
              value={`-${money(paid)}`}
              danger
            />

            {/* <TotalRow
              label="Payment Received"
              value={`-${money(paid)}`}
              danger
            /> */}

            {(invoice.status === "Paid" || invoice.status === "Partially Paid") &&
              paid > 0 &&
              (invoice.payments || []).map((p, idx) => (
                <Text
                  key={String(p._id || idx)}
                  style={{ fontSize: 11, color: "#475569", marginBottom: 4, textAlign: "right" }}
                >
                  • {p.paymentMethod || "Other"}: {money(p.amount)}
                  {p.paidAt ? ` (${dateText(p.paidAt)})` : ""}
                </Text>
              ))}

            <TotalRow
              label="Balance Due"
              value={money(balance)}
              bold
              background
            />

            {invoice.status === "Paid" && (
              <Image
                source={require("../../asstes/paid_stamp.png")}
                style={{
                  width: 115,
                  height: 115,
                  alignSelf: "center",
                  marginTop: 14,
                  transform: [{ rotate: "-14deg" }],
                  opacity: 0.9,
                }}
                resizeMode="contain"
              />
            )}

            {invoice.status === "Partially Paid" && (
              <View
                style={{
                  alignSelf: "center",
                  marginTop: 14,
                  borderWidth: 2,
                  borderColor: "#B45309",
                  backgroundColor: "#FEF3C7",
                  borderRadius: 8,
                  paddingHorizontal: 16,
                  paddingVertical: 6,
                  transform: [{ rotate: "-8deg" }],
                }}
              >
                <Text style={{ color: "#B45309", fontFamily: fonts.bold, fontSize: 13 }}>
                  PARTIALLY PAID
                </Text>
              </View>
            )}

            {invoice.status === "Cancelled" && (
              <View
                style={{
                  alignSelf: "center",
                  marginTop: 14,
                  borderWidth: 2,
                  borderColor: "#B91C1C",
                  backgroundColor: "#FEE2E2",
                  borderRadius: 8,
                  paddingHorizontal: 16,
                  paddingVertical: 6,
                  transform: [{ rotate: "-8deg" }],
                }}
              >
                <Text style={{ color: "#B91C1C", fontFamily: fonts.bold, fontSize: 13 }}>
                  CANCELLED
                </Text>
              </View>
            )}
          </View>
          {invoice.status === "Cancelled" && !!invoice.cancellationReason && (
            <View
              style={{
                marginTop: 14,
                padding: 12,
                borderLeftWidth: 4,
                borderLeftColor: "#DC2626",
                backgroundColor: "#FEF2F2",
                borderRadius: 6,
              }}
            >
              <Text style={{ color: "#991B1B", fontFamily: fonts.bold, fontSize: 12, marginBottom: 4 }}>
                Cancellation Reason
              </Text>
              <Text style={{ color: "#7F1D1D", fontSize: 12, lineHeight: 18 }}>
                {invoice.cancellationReason}
              </Text>
            </View>
          )}
          {!!invoice.clinicalSummary && (
            <View style={styles.notesSection}>
              <Text style={styles.sectionLabel}>
                Clinical Summary
              </Text>

              <Text style={styles.notesText}>
                {invoice.clinicalSummary}
              </Text>
            </View>
          )}

          {!!invoice.notes && (
            <View style={styles.notesSection}>
              <Text style={styles.sectionLabel}>
                Notes
              </Text>

              <Text style={styles.notesText}>
                {invoice.notes}
              </Text>
            </View>
          )}

          {!!invoice.termsAndConditions && (
            <View style={styles.notesSection}>
              <Text style={styles.sectionLabel}>
                Terms & Conditions
              </Text>

              <Text style={styles.notesText}>
                {invoice.termsAndConditions}
              </Text>
            </View>
          )}
          {!isPreview && (
            <TouchableOpacity
              style={[
                styles.downloadButton,
                downloading && styles.disabledButton,
              ]}
              activeOpacity={0.8}
              disabled={downloading}
              onPress={handleDownloadPdf}
            >
              {downloading
                ? (
                  <ActivityIndicator
                    color="#FFFFFF"
                    size="small"
                  />
                )
                : (
                  <Feather
                    name="download"
                    size={fontSize(20)}
                    color="#100909"
                  />
                )}

              <Text style={styles.downloadText}>
                {downloading
                  ? "Generating PDF..."
                  : "Download Invoice PDF"}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </ScrollView>

    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#F5F8FB",
  },

  scroll: {
    flex: 1,
  },

  scrollContent: {
    paddingHorizontal:wp(16),
    paddingTop: 16,
    paddingBottom: hp(24),
  },

  invoicePaper: {
    backgroundColor: "#FFFFFF",
    borderRadius:wp(12),
    paddingHorizontal:wp(20),
    paddingTop: 28,
    paddingBottom: 40,
    elevation: 2,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 5,
  },

  invoiceHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    minHeight: 170,
  },

  companySection: {
    flex: 1,
    paddingRight: 10,
  },

  logo: {
    width: wp(52),
    height: wp(52),
    marginBottom: 12,
  },

  companyName: {
    fontSize:fontSize(12),
    fontFamily: fonts.bold,
    color: colors.primary,
    lineHeight: 28,
  },

  companyAddress: {
    fontSize:fontSize(10),
    fontFamily: fonts.regular,
    color: colors.blackFont,
    lineHeight: 24,
  },

  invoiceHeading: {
    flex: 1,
    alignItems: "flex-end",
    paddingTop: 25,
  },

  invoiceTitle: {
    fontSize:fontSize(18),
    fontFamily: fonts.regular,
    color: "#1F2937",
    letterSpacing: 1,
    lineHeight: 28,
  },

  invoiceNumber: {
    fontSize:fontSize(10),
    color: "#6B7280",
    fontFamily: fonts.regular,
    lineHeight: 13,
  },

  balanceHeaderLabel: {
    marginTop: 20,
    fontSize:fontSize(10),
    color: "#94A3B8",
    fontFamily: fonts.regular,
  },

  balanceHeaderValue: {
    marginTop: 4,
    fontSize:fontSize(15),
    color: "#1E293B",
    fontFamily: fonts.bold,
  },

  statusText: {
    marginTop: 6,
    fontSize:fontSize(10),
    color: "#64748B",
    fontFamily: fonts.semiBold,
  },

  detailsSection: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 22,
    marginBottom: 26,
  },

  studentSection: {
    flex: 1,
    paddingRight: 10,
  },

  sectionLabel: {
    fontSize:fontSize(11),
    color: "#94A3B8",
    fontFamily: fonts.regular,
    marginBottom: 5,
  },

  personName: {
    fontSize:fontSize(11),
    color: "#1E293B",
    fontFamily: fonts.semiBold,
  },

  smallText: {
    fontSize:fontSize(10),
    color: "#64748B",
    fontFamily: fonts.regular,
    lineHeight: 15,
  },

  billToLabel: {
    marginTop: 15,
  },

  invoiceMeta: {
    flex: 1,
    justifyContent: "flex-end",
    gap: 8,
  },

  detailRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 5,
  },

  detailLabel: {
    fontSize:fontSize(9),
    color: "#94A3B8",
    fontFamily: fonts.regular,
    flex: 1,
  },

  detailValue: {
    fontSize:fontSize(9),
    color: "#1E293B",
    fontFamily: fonts.regular,
    textAlign: "right",
    flex: 1,
  },

  tableHeader: {
    flexDirection: "row",
    backgroundColor: "#176B9E",
    paddingVertical: 10,
    paddingHorizontal:wp(5),
  },

  tableHeadingText: {
    color: "#FFFFFF",
    fontSize:fontSize(9),
    fontFamily: fonts.regular,
  },

  colNumber: {
    width: "7%",
  },

  colService: {
    width: "34%",
    paddingRight: 4,
  },

  colDuration: {
    width: "18%",
  },

  colRate: {
    width: "20%",
    textAlign: "right",
  },

  colAmount: {
    width: "21%",
    textAlign: "right",
  },

  tableRow: {
    flexDirection: "row",
    paddingHorizontal:wp(5),
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
    minHeight: 75,
  },

  cellText: {
    fontSize:fontSize(9),
    color: "#475569",
    fontFamily: fonts.regular,
    lineHeight: 14,
  },

  serviceName: {
    fontSize:fontSize(10),
    color: "#1E293B",
    fontFamily: fonts.semiBold,
    lineHeight: 14,
  },

  serviceDescription: {
    fontSize:fontSize(9),
    color: "#94A3B8",
    fontFamily: fonts.regular,
    marginTop: 4,
  },

  itemDiscount: {
    fontSize:fontSize(9),
    color: "#DC2626",
    fontFamily: fonts.regular,
    marginTop: 5,
  },

  totalsSection: {
    marginTop: 30,
    marginLeft: "32%",
    marginBottom: 28,
  },

  totalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 7,
    gap: 8,
  },

  totalLabel: {
    flex: 1,
    fontSize:fontSize(10),
    color: "#475569",
    fontFamily: fonts.regular,
  },

  totalValue: {
    fontSize:fontSize(10),
    color: "#334155",
    fontFamily: fonts.regular,
    textAlign: "right",
  },

  bold: {
    fontFamily: fonts.bold,
    color: "#1E293B",
  },

  danger: {
    color: "#EF4444",
  },

  balanceRow: {
    backgroundColor: "#F1F3F5",
    borderRadius:wp(3),
    paddingHorizontal:wp(8),
    marginTop: 4,
  },

  notesSection: {
    marginTop: 22,
  },

  notesText: {
    fontSize:fontSize(10),
    color: "#475569",
    fontFamily: fonts.regular,
    lineHeight: 16,
  },

  downloadButton: {
    marginTop: hp(65),
    height: hp(54),
    backgroundColor: "#FA8C28",
    borderRadius:wp(12),
    borderWidth: 1,
    borderColor: "#B65A08",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    elevation: 3,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12,
    shadowRadius: 5,
  },

  downloadText: {
    fontSize:fontSize(14),
    color: "#100909",
    fontFamily: fonts.semiBold,
    lineHeight:18
  },

  disabledButton: {
    opacity: 0.6,
  },

  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
  },

  loadingText: {
    marginTop: 12,
    fontSize:fontSize(14),
    color: "#64748B",
    fontFamily: fonts.regular,
  },

  retryButton: {
    marginTop: 18,
    paddingHorizontal:wp(24),
    paddingVertical: 12,
    backgroundColor: colors.primary,
    borderRadius:wp(10),
  },

  retryText: {
    color: "#FFFFFF",
    fontFamily: fonts.semiBold,
  },
});
