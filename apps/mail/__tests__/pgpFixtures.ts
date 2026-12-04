// OpenPGP mail made by GnuPG 2.4 (not by Desk), for the interop tests.
// Ada's Desk key is a fixed P-256 pair; Grace is an ordinary GnuPG user
// (Ed25519 + Cv25519) who encrypted to Ada's Desk-derived OpenPGP key.

export const ADA_DESK_KEY = {
  privateJwk: {
    crv: "P-256",
    d: "7PipbIbp9XlcmAP_zIzubstuF6aIVVODmbRyeB1jHDs",
    ext: true,
    key_ops: ["sign"],
    kty: "EC",
    x: "8KQYKbhH9Nmcrb78gjmU-CC-sWB7BbSq_SsQvkZlxxQ",
    y: "M84b2DrbznXQwn5nkvpbWVHdWHt_Ab1xpXmtXYbC16M",
  },
  publicJwk: {
    crv: "P-256",
    ext: true,
    key_ops: ["verify"],
    kty: "EC",
    x: "8KQYKbhH9Nmcrb78gjmU-CC-sWB7BbSq_SsQvkZlxxQ",
    y: "M84b2DrbznXQwn5nkvpbWVHdWHt_Ab1xpXmtXYbC16M",
  },
};

export const GRACE_PUBLIC =
  "-----BEGIN PGP PUBLIC KEY BLOCK-----\n\nmDMEaxM7FBYJKwYBBAHaRw8BAQdAiunV4jMOgNstv9fBLW8zOHkP6E40U1g3fepi\nJO3G9Ti0GUdyYWNlIDxncmFjZUBleGFtcGxlLm9yZz6IkwQTFgoAOxYhBFhtBFCO\n9wXu7QYcObt58/lCmjEUBQJrEzsUAhsDBQsJCAcCAiICBhUKCQgLAgQWAgMBAh4H\nAheAAAoJELt58/lCmjEUeVABAPyWJk+wjUtWZAf401bOBnw5LZ61BE6Zfk7MKIeR\n326wAQCZOFt2jnjASp2umXwmhqYjPleaP/dTCXmiHh51V9HwALg4BGsTOxQSCisG\nAQQBl1UBBQEBB0CPPqRi5coyDaafUbImKlc2Q+a2/+zt3uDWrnDIV1m/CwMBCAeI\neAQYFgoAIBYhBFhtBFCO9wXu7QYcObt58/lCmjEUBQJrEzsUAhsMAAoJELt58/lC\nmjEUPpYBAJBqJRhYX804miw1V2D/xQe+Erk7HxDz1VF0XK8SGuB+AP9MxBhLLEQB\n5aaUrKjSruiWWke8Os1UtlJLaqj8YrdpCw==\n=+J95\n-----END PGP PUBLIC KEY BLOCK-----\n";

/** gpg --sign --encrypt -r ada (inline text). */
export const GPG_INLINE =
  "-----BEGIN PGP MESSAGE-----\n\nhH4DOqQF0GaTYFISAgMERVqYqH5q33h/XZkfJxBSvkrHurVBH60sP+/MDr5BAjwG\nFjqd6pIuWTQefF88PatDAayfx3VBB6Kep7aSe4+HQDANwaQuVrimakhUEU+YeOlg\nnKJS//iJJN4QPl7Hraoo6S2FIAGVYYoBpFGxDqjzTSPSwCwBBKYm6pa3BSsbaHro\nWhgs/9oRYxfEikHXVQI8XMQ2dFfkPyMeiCMMjYf0RTzT33nXof8hzhr5EA5F7Yl2\n6QpZPM7DouYJqqfIdCAFXR6dhtFqPJGbVJ75Fgj5c1ickWzVWZm3GYtqTQxNTzCA\nFGgrE3FQRjcrS3mDaNclSty5hpIFy57rGsn5R5g9VHW/93ZWCyGcPJ5qMxtRwmzS\nnAmC7U+6TLsEEqUrYEXqlh6NURwy+j7JMbXNfBFfYNCG1K20VxGNeEh6yCQlJ0hg\n476fLMH43zLz/6fD/xrgP8dg8JTqEUVrwMvlNM0udA==\n=nZGO\n-----END PGP MESSAGE-----\n";

/** gpg --sign --encrypt of a MIME entity: the PGP/MIME payload. */
export const GPG_MIME =
  "-----BEGIN PGP MESSAGE-----\n\nhH4DOqQF0GaTYFISAgMEa37Z9r7DKmDe1dyfkKxuzDN2jIQXGK+VOEpQRJUmOz5P\n1FXQS4A/IbID0wdkOWQqFg1d0iJgBqCCemMPSSx0GDA8e8/zNFJUN0UImXQ149UI\nGy9v5JG3QOWScnEsA8SU+U59rTRezo6svqeT0Wm1oDzSwFEBBNGrpN7T93A+jmw6\n5Sxpgy9xU8AD5LtTM6sGH3bFvaNqz1VpjVR9/oq1hKLvq/RjnzVlrenrHSgaM0gK\n2TAJT8NG/iEAfwpNmz+ifQRPY3ieH7OMElMSWHElxUzPjOF88Y3adtg2sCCW+RaJ\nf3DuW6KD0ORKqCDje2hajBuXNdWetss7hCiNH6fA2Xzxj2g2OEJz3o1kXC+Re5/S\nZPI66+m1aEE+1kZ7Xeaj+y9zm7ka7CR03PdvURByj4oza3VUS2V4o6THNprfKn8E\nU6gNbDEhBBZdONSh3/zt3BK/sq0K5cQefXrh3BU7BW8syZOXsSKakdy0Kf9WQcpQ\nhxOcntt0ccfKIg5WLiLDqTBh/S0=\n=UgKQ\n-----END PGP MESSAGE-----\n";

/** A MIME entity (CRLF) and gpg's detached signature of it. */
export const GPG_SIGNED_PART =
  "Content-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: 7bit\r\n\r\nSigned, not sealed.\r\n";
export const GPG_SIGNED_SIG =
  "-----BEGIN PGP SIGNATURE-----\n\niIgEABYKADAWIQRYbQRQjvcF7u0GHDm7efP5QpoxFAUCaxM7FBIcZ3JhY2VAZXhh\nbXBsZS5vcmcACgkQu3nz+UKaMRRQYAD+ML69fsx+UHQ6ie5Hiz+WTrAyuWikTjbx\n7ybJ7gs59xMBANQtT/WGpjnzxBYIwc/lwyKBpIyCX4sSrsu//Um4RxgI\n=D9xE\n-----END PGP SIGNATURE-----\n";

/** gpg --clearsign */
export const GPG_CLEARSIGNED =
  "-----BEGIN PGP SIGNED MESSAGE-----\nHash: SHA512\n\nSigned in the clear.\n-----BEGIN PGP SIGNATURE-----\n\niIgEARYKADAWIQRYbQRQjvcF7u0GHDm7efP5QpoxFAUCaxM7FBIcZ3JhY2VAZXhh\nbXBsZS5vcmcACgkQu3nz+UKaMRQECAEAmb6N063Y22uGsS6Eplmdcwq1EVhPe+le\nXplntxsd13QBAPXugrfEki+Kl/8aorkzT+KwkvB/uw2MXUNWP5m6WKgE\n=5JR6\n-----END PGP SIGNATURE-----\n";
