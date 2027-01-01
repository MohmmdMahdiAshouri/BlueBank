import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { gregorianIsoToJalali, jalaliToGregorianIso } from './mappers.ts';

describe('enrollment date mappers', () => {
  it('converts Jalali dates to Gregorian ISO YYYY-MM-DD including leap-year Esfand 30', () => {
    // Arrange
    const inputs = ['1380/01/01', '1377/02/24', '1403/12/30', '1404/01/01'];

    // Act
    const results = inputs.map((value) => jalaliToGregorianIso(value));

    // Assert
    assert.deepEqual(results, ['2001-03-21', '1998-05-14', '2025-03-20', '2025-03-21']);
  });

  it('converts Gregorian ISO dates to Jalali YYYY/MM/DD including Gregorian leap day', () => {
    // Arrange
    const inputs = ['2001-03-21', '1998-05-14', '2024-02-29', '2025-03-20'];

    // Act
    const results = inputs.map((value) => gregorianIsoToJalali(value));

    // Assert
    assert.deepEqual(results, ['1380/01/01', '1377/02/24', '1402/12/10', '1403/12/30']);
  });

  it('round-trips dates symmetrically across calendar boundaries', () => {
    // Arrange
    const jalaliSamples = ['1350/11/22', '1380/01/01', '1399/12/30', '1403/12/30', '1405/06/31'];

    // Act
    const roundTripped = jalaliSamples.map((value) =>
      gregorianIsoToJalali(jalaliToGregorianIso(value)),
    );

    // Assert
    assert.deepEqual(roundTripped, jalaliSamples);
  });

  it('throws on invalid Jalali and Gregorian dates', () => {
    // Arrange
    const badJalali = ['1402/12/30', '1380-01-01', '1380/13/01', 'invalid'];
    const badGregorian = ['2023-02-29', '2001/03/21', '2001-13-01', 'not-a-date'];

    // Act / Assert
    for (const value of badJalali) {
      assert.throws(() => jalaliToGregorianIso(value), /Invalid Jalali date/);
    }
    for (const value of badGregorian) {
      assert.throws(() => gregorianIsoToJalali(value), /Invalid Gregorian ISO date/);
    }
  });
});
