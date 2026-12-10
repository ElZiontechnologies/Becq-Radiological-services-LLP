package com.becq.qamanager.accounts;

/** BECQ's details printed on invoices, edited in Accounts > Business details. The bank belongs to Settings and is not changed here. SAC, GST %, due date, terms and the number prefix are typed on each invoice. */
public record ProfileForm(String companyName, String address, String phone, String email, String gstin, String pan) {
}
