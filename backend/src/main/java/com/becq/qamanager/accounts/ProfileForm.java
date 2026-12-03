package com.becq.qamanager.accounts;

import java.math.BigDecimal;

/** BECQ's details printed on invoices, kept by Accounts until the Settings module takes them over. */
public record ProfileForm(String companyName, String address, String phone, String email, String gstin, String pan,
		String bankName, String bankAccount, String bankIfsc, String bankBranch, String upiId, String sacCode,
		BigDecimal gstRate, String invoicePrefix, Integer paymentDays, String terms) {
}
