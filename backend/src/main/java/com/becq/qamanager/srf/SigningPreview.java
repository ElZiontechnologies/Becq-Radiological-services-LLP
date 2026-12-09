package com.becq.qamanager.srf;

/** The client's signing page: who signs, and the image (a data URL) of the signature and seal. */
public record SigningPreview(String name, String designation, String image) {
}
