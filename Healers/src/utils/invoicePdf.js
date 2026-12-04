import { Asset } from 'expo-asset';
import * as FileSystem from 'expo-file-system/legacy';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

// import Share from 'react-native-share';
import { getInvoiceByIdApi } from '../api/admin/api';

// ...COMPANY, money, dateText, escapeHtml, durationText, getInvoiceHtml go here...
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

const getInvoiceHtml = (invoice, logoBase64, paidStampBase64 = "") => {
  const child = invoice.childId || {};
  const parent = invoice.parentId || {};
  const items = invoice.items || [];
  const clinic = {
    name: invoice.clinic?.name || "HEALERS INSTITUTION",
    address: invoice.clinic?.address || "",
    phone: invoice.clinic?.phone || "",
    email: invoice.clinic?.email || "",
  };

  const subTotal = Number(invoice.subTotal || 0);
  const discount = Number(invoice.discountAmount || 0);
  const tax = Number(invoice.taxAmount || 0);
  const total = Number(invoice.totalAmount || 0);
  const paid = Number(invoice.paidAmount || 0);
  const balance = Number(invoice.balanceDue ?? total - paid);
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
    .cancel-reason-box { margin-top: 20px; padding: 12px 14px; border-left: 4px solid #dc2626; background: #fef2f2; border-radius: 6px; page-break-inside: avoid; }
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

export const generateInvoicePdf = async (invoice) => {
  const logoAsset = Asset.fromModule(require("../asstes/logo.png"));
  await logoAsset.downloadAsync();
  const logoUri = logoAsset.localUri || logoAsset.uri;
  const logoBase64 = logoUri
    ? await FileSystem.readAsStringAsync(logoUri, { encoding: FileSystem.EncodingType.Base64 })
    : "";

  let paidStampBase64 = "";
  if (invoice.status === "Paid") {
    const stampAsset = Asset.fromModule(require("../asstes/paid_stamp.png"));
    await stampAsset.downloadAsync();
    const stampUri = stampAsset.localUri || stampAsset.uri;
    if (stampUri) {
      paidStampBase64 = await FileSystem.readAsStringAsync(stampUri, {
        encoding: FileSystem.EncodingType.Base64,
      });
    }
  }

  const html = getInvoiceHtml(invoice, logoBase64, paidStampBase64);

  const result = await Print.printToFileAsync({
    html,
    base64: true,
    width: 595,
    height: 842,
  });

  if (!result.base64) throw new Error("PDF generation failed.");

  const safeNumber = String(
    invoice.invoiceNumber || invoice._id || "Invoice",
  ).replace(/[^a-zA-Z0-9_-]/g, "_");

  const uri = `${FileSystem.documentDirectory}${safeNumber}_${Date.now()}.pdf`;

  await FileSystem.writeAsStringAsync(uri, result.base64, {
    encoding: FileSystem.EncodingType.Base64,
  });

  const info = await FileSystem.getInfoAsync(uri, { size: true });
  if (!info.exists || !info.size) throw new Error("PDF could not be saved.");

  return uri;
};

// Used by the list screens: takes an invoice id, builds the PDF, opens share sheet
export const shareInvoicePdfById = async (invoiceId) => {
  const result = await getInvoiceByIdApi(invoiceId);

  if (!result?.success) {
    throw new Error(result?.message || "Invoice not found.");
  }

  const invoice = result.data;
  const uri = await generateInvoicePdf(invoice);

  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) {
    throw new Error("Sharing is not available on this device.");
  }

  await Sharing.shareAsync(uri, {
    mimeType: "application/pdf",
    UTI: "com.adobe.pdf",
    dialogTitle: `Invoice ${invoice.invoiceNumber}`,
  });
};
// export const shareInvoicePdfToWhatsApp = async (invoiceId) => {
//   const result = await getInvoiceByIdApi(invoiceId);

//   if (!result?.success) {
//     throw new Error(result?.message || "Invoice not found.");
//   }

//   const invoice = result.data;
//   const uri = await generateInvoicePdf(invoice); 

//   try {
//     await Share.shareSingle({
//       social: Share.Social.WHATSAPP,
//       url: uri,
//       type: "application/pdf",
//       filename: `Invoice_${invoice.invoiceNumber}`,
//       message: `Invoice ${invoice.invoiceNumber}`,
//     });
//   } catch (error) {
//     const msg = String(error?.message || "");

//     if (msg.includes("User did not share") || msg.includes("cancel")) {
//       return;
//     }

//     if (
//       msg.toLowerCase().includes("not installed")
//       || msg.toLowerCase().includes("not found")
//       || msg.toLowerCase().includes("no app")
//     ) {
//       throw new Error("WhatsApp is not installed on this device.");
//     }

//     throw error;
//   }
// };
